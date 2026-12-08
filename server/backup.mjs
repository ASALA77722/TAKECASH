import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import {
  chmodSync,
  closeSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
  fsyncSync,
} from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';

const MAGIC = Buffer.from('TCBACK01', 'ascii');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + IV_BYTES;
const FILE_SUFFIX = '.sqlite.aesgcm';

export function decodeBackupEncryptionKey(encoded) {
  if (typeof encoded !== 'string' || !encoded.trim()) {
    throw new Error('TAKECASH_BACKUP_ENCRYPTION_KEY is required for encrypted database backups.');
  }
  const value = encoded.trim();
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32 || key.toString('base64') !== value) {
    throw new Error('TAKECASH_BACKUP_ENCRYPTION_KEY must be canonical base64 for exactly 32 random bytes.');
  }
  return key;
}

function syncDirectory(directory) {
  let descriptor;
  try {
    descriptor = openSync(directory, 'r');
    fsyncSync(descriptor);
  } catch { /* Some filesystems do not support syncing directory descriptors. */ }
  finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function syncFile(filePath) {
  const descriptor = openSync(filePath, 'r+');
  try { fsyncSync(descriptor); } finally { closeSync(descriptor); }
}

function validateSqliteFile(filePath) {
  const database = new Database(filePath, { readonly: true, fileMustExist: true });
  try {
    const results = database.pragma('integrity_check');
    if (results.length !== 1 || results[0]?.integrity_check !== 'ok') {
      throw new Error('SQLite integrity_check failed.');
    }
    const version = database.prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations').get().version;
    if (!Number.isSafeInteger(version) || version < 1) throw new Error('SQLite schema_migrations is missing or empty.');
    return version;
  } finally {
    database.close();
  }
}

function secureTimestamp(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('Invalid backup timestamp.');
  return date.toISOString().replace(/[:.]/g, '-');
}

function pruneOldBackups(directory, retentionCount) {
  const entries = [];
  for (const name of readdirSync(directory)) {
    if (!/^takecash-.*\.sqlite\.aesgcm$/.test(name)) continue;
    const filePath = path.join(directory, name);
    try {
      const fileStat = lstatSync(filePath);
      if (fileStat.isFile() && !fileStat.isSymbolicLink()) entries.push(name);
    } catch { /* Ignore files removed concurrently or malformed directory entries. */ }
  }
  entries.sort((left, right) => right.localeCompare(left));
  for (const name of entries.slice(retentionCount)) unlinkSync(path.join(directory, name));
}

export async function createEncryptedBackup(database, {
  backupDirectory,
  encryptionKey,
  retentionCount = 14,
  now = Date.now(),
} = {}) {
  if (typeof backupDirectory !== 'string' || !backupDirectory.trim()) throw new Error('A dedicated TAKECASH_BACKUP_DIR is required.');
  if (!Number.isSafeInteger(retentionCount) || retentionCount < 1 || retentionCount > 365) {
    throw new Error('Backup retention must be an integer from 1 to 365 files.');
  }
  const key = Buffer.isBuffer(encryptionKey) ? Buffer.from(encryptionKey) : decodeBackupEncryptionKey(encryptionKey);
  if (key.length !== 32) throw new Error('AES-256-GCM backup key must contain exactly 32 bytes.');

  const directory = path.resolve(backupDirectory);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  chmodSync(directory, 0o700);
  const token = randomUUID();
  const plaintextPath = path.join(directory, `.takecash-${token}.sqlite.part`);
  const encryptedPath = path.join(directory, `.takecash-${token}.enc.part`);
  const finalPath = path.join(directory, `takecash-${secureTimestamp(now)}-${token}${FILE_SUFFIX}`);

  try {
    await database.backup(plaintextPath);
    chmodSync(plaintextPath, 0o600);
    const schemaVersion = validateSqliteFile(plaintextPath);
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encryptStream = new Transform({
      transform(chunk, _encoding, callback) {
        try { callback(null, cipher.update(chunk)); } catch (error) { callback(error); }
      },
      flush(callback) {
        try {
          const finalChunk = cipher.final();
          if (finalChunk.length) this.push(finalChunk);
          this.push(cipher.getAuthTag());
          callback();
        } catch (error) { callback(error); }
      },
    });
    writeFileSync(encryptedPath, Buffer.concat([MAGIC, iv]), { flag: 'wx', mode: 0o600 });
    await pipeline(
      createReadStream(plaintextPath),
      encryptStream,
      createWriteStream(encryptedPath, { flags: 'a', mode: 0o600 }),
    );
    chmodSync(encryptedPath, 0o600);
    syncFile(encryptedPath);
    renameSync(encryptedPath, finalPath);
    pruneOldBackups(directory, retentionCount);
    syncDirectory(directory);
    return { path: finalPath, fileName: path.basename(finalPath), schemaVersion };
  } finally {
    for (const temporaryPath of [plaintextPath, encryptedPath]) {
      try { rmSync(temporaryPath, { force: true }); } catch { /* Best-effort cleanup of unique temporary files. */ }
    }
  }
}

export async function restoreEncryptedBackup({ backupPath, targetPath, encryptionKey } = {}) {
  if (typeof backupPath !== 'string' || !backupPath.trim()) throw new Error('An encrypted backup path is required.');
  if (typeof targetPath !== 'string' || !targetPath.trim()) throw new Error('An explicit, new restore target path is required.');
  const key = Buffer.isBuffer(encryptionKey) ? Buffer.from(encryptionKey) : decodeBackupEncryptionKey(encryptionKey);
  if (key.length !== 32) throw new Error('AES-256-GCM backup key must contain exactly 32 bytes.');

  const source = path.resolve(backupPath);
  const target = path.resolve(targetPath);
  const sourceStat = lstatSync(source);
  if (!sourceStat.isFile() || sourceStat.isSymbolicLink()) throw new Error('Backup source must be a regular file, not a symlink.');
  if (source === target) throw new Error('Restore target must differ from the encrypted backup.');
  if (existsSync(target)) throw new Error('Restore target already exists; refusing to overwrite it.');
  if (sourceStat.size <= HEADER_BYTES + TAG_BYTES) throw new Error('Backup file is truncated.');

  const descriptor = openSync(source, 'r');
  const header = Buffer.alloc(HEADER_BYTES);
  const tag = Buffer.alloc(TAG_BYTES);
  try {
    if (readSync(descriptor, header, 0, HEADER_BYTES, 0) !== HEADER_BYTES) throw new Error('Backup header is truncated.');
    if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Unknown TAKECASH backup format.');
    if (readSync(descriptor, tag, 0, TAG_BYTES, sourceStat.size - TAG_BYTES) !== TAG_BYTES) throw new Error('Backup authentication tag is truncated.');
  } finally {
    closeSync(descriptor);
  }

  mkdirSync(path.dirname(target), { recursive: true });
  const temporaryPath = path.join(path.dirname(target), `.takecash-restore-${randomUUID()}.sqlite.part`);
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, header.subarray(MAGIC.length, HEADER_BYTES));
    decipher.setAuthTag(tag);
    const decryptStream = new Transform({
      transform(chunk, _encoding, callback) {
        try { callback(null, decipher.update(chunk)); } catch (error) { callback(error); }
      },
      flush(callback) {
        try {
          const finalChunk = decipher.final();
          if (finalChunk.length) this.push(finalChunk);
          callback();
        } catch (error) { callback(new Error('Backup authentication failed: wrong key or damaged file.')); }
      },
    });
    const ciphertextLength = sourceStat.size - HEADER_BYTES - TAG_BYTES;
    await pipeline(
      createReadStream(source, { start: HEADER_BYTES, end: HEADER_BYTES + ciphertextLength - 1 }),
      decryptStream,
      createWriteStream(temporaryPath, { flags: 'wx', mode: 0o600 }),
    );
    chmodSync(temporaryPath, 0o600);
    syncFile(temporaryPath);
    const schemaVersion = validateSqliteFile(temporaryPath);
    // Hard-link creation is atomic and fails instead of replacing a raced target.
    linkSync(temporaryPath, target);
    unlinkSync(temporaryPath);
    chmodSync(target, 0o600);
    syncDirectory(path.dirname(target));
    return { path: target, schemaVersion };
  } finally {
    try { rmSync(temporaryPath, { force: true }); } catch { /* Best-effort cleanup. */ }
  }
}
