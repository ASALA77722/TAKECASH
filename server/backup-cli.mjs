import path from 'node:path';
import { createEncryptedBackup, decodeBackupEncryptionKey, restoreEncryptedBackup } from './backup.mjs';
import { closeDatabase, openDatabase } from './db.mjs';
import { validateProductionConfig } from './production-config.mjs';
import { isPathWithin, resolvePathWithExistingAncestor } from './path-safety.mjs';

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const config = validateProductionConfig();
  const encryptionKey = config?.backupKey ?? decodeBackupEncryptionKey(process.env.TAKECASH_BACKUP_ENCRYPTION_KEY);

  if (command === 'create') {
    if (args.length !== 0) throw new Error('Usage: npm run backup:create');
    const backupDirectory = config?.backupDirectory ?? process.env.TAKECASH_BACKUP_DIR;
    if (!backupDirectory) throw new Error('Set TAKECASH_BACKUP_DIR before creating a backup.');
    const database = openDatabase(config?.databasePath);
    try {
      const result = await createEncryptedBackup(database, {
        backupDirectory,
        staticDirectory: config?.staticDirectory ?? null,
        encryptionKey,
        retentionCount: config?.backupRetentionCount ?? Number(process.env.TAKECASH_BACKUP_RETENTION_COUNT ?? 14),
      });
      console.log(`Encrypted backup created: ${result.path} (schema v${result.schemaVersion}).`);
    } finally {
      closeDatabase(database);
    }
    return;
  }

  if (command === 'restore') {
    const [backupPath, targetPath, ...extra] = args;
    if (!backupPath || !targetPath || extra.length || !path.isAbsolute(backupPath) || !path.isAbsolute(targetPath)) {
      throw new Error('Usage: npm run backup:restore -- /absolute/path/to/backup.sqlite.aesgcm /absolute/path/to/new-restore.sqlite');
    }
    if (config) {
      const resolvedTarget = resolvePathWithExistingAncestor(targetPath, 'Restore target').path;
      if (resolvedTarget === config.databasePath || isPathWithin(config.staticDirectory, resolvedTarget)) {
        throw new Error('Restore to a new private file outside the production database and public dist; the CLI will never replace either.');
      }
    }
    const result = await restoreEncryptedBackup({
      backupPath, targetPath, encryptionKey, staticDirectory: config?.staticDirectory ?? null,
    });
    console.log(`Backup restored to new file: ${result.path} (schema v${result.schemaVersion}).`);
    console.log('The existing database was not overwritten. Stop the service and follow the documented swap procedure only after verifying the restored copy.');
    return;
  }

  throw new Error('Usage: npm run backup:create | npm run backup:restore -- /absolute/backup/path /absolute/new/restore/path');
}

main().catch((error) => {
  console.error(error?.message ?? 'Backup operation failed.');
  process.exitCode = 1;
});
