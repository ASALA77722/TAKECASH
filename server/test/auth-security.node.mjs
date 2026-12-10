import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { test } from 'node:test';
import {
  completeEmailChange,
  completePasswordRecovery,
  createAdminUser,
  createAuthenticatedSession,
  getSession,
  issueAccountSecurityToken,
  issueEmailChangeToken,
  loginMember,
  registerMember,
  verifyEmailAddress,
  verifyLoginCredentials,
} from '../auth.mjs';
import {
  adminMfaEnabled,
  adminMfaRecoveryCodeCount,
  beginAdminMfaEnrollment,
  confirmAdminMfaEnrollment,
  createAdminMfaChallenge,
  decodeBase32,
  decodeMfaEncryptionKey,
  decryptMfaSecret,
  encryptMfaSecret,
  encodeBase32,
  findAdminMfaChallenge,
  totpCode,
  verifyAdminMfa,
} from '../admin-mfa.mjs';
import { closeDatabase, openDatabase } from '../db.mjs';
import {
  CURRENT_PASSWORD_SCRYPT_PROFILE,
  hashPassword,
  hashSessionToken,
  SUPPORTED_PASSWORD_SCRYPT_PROFILES,
  validatePassword,
  verifyPassword,
  sessionExpiry,
  ADMIN_SESSION_TTL_MS,
  SCRYPT_MAX_CONCURRENT,
  SCRYPT_DEFAULT_QUEUE_LIMIT,
  SCRYPT_MAX_QUEUE_LIMIT,
  SCRYPT_QUEUE_LIMIT,
  ScryptQueueFullError,
  ScryptWorkQueue,
  parseScryptQueueLimit,
} from '../security.mjs';
import { appendSecurityEvent, consumePersistentRateLimit } from '../security-controls.mjs';

function temporaryDatabase(t, prefix = 'takecash-auth-security-') {
  const root = mkdtempSync(path.join(os.tmpdir(), prefix));
  const databasePath = path.join(root, 'state.sqlite');
  const database = openDatabase(databasePath);
  t.after(() => {
    closeDatabase(database);
    rmSync(root, { recursive: true, force: true });
  });
  return { database, databasePath };
}

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

test('scrypt queue keeps four running jobs, caps waiting work, and resumes after saturation', async () => {
  assert.equal(SCRYPT_MAX_CONCURRENT, 4);
  const queue = new ScryptWorkQueue({ maxRunning: SCRYPT_MAX_CONCURRENT, maxQueued: 2 });
  const releases = new Map();
  const started = [];
  let runningOperations = 0;
  let peakOperations = 0;
  const operation = (id) => () => new Promise((resolve, reject) => {
    runningOperations += 1;
    peakOperations = Math.max(peakOperations, runningOperations);
    started.push(id);
    releases.set(id, (value) => {
      runningOperations -= 1;
      if (value instanceof Error) reject(value);
      else resolve(value);
    });
  });

  const running = Array.from({ length: 4 }, (_, index) => queue.run(operation(index)));
  await nextTurn();
  assert.deepEqual(started, [0, 1, 2, 3]);
  assert.deepEqual(queue.getStats(), { running: 4, queued: 0, maxRunning: 4, maxQueued: 2 });

  const waiting = [4, 5].map((index) => queue.run(operation(index)));
  assert.deepEqual(queue.getStats(), { running: 4, queued: 2, maxRunning: 4, maxQueued: 2 });
  await assert.rejects(queue.run(operation(6)), (error) => {
    assert.ok(error instanceof ScryptQueueFullError);
    assert.equal(error.code, 'SCRYPT_QUEUE_FULL');
    assert.equal(error.status, 503);
    return true;
  });
  assert.deepEqual(started, [0, 1, 2, 3], 'a rejected task is not retained or started');

  releases.get(0)('done-0');
  assert.equal(await running[0], 'done-0');
  await nextTurn();
  assert.ok(started.includes(4), 'a queued task takes the released slot');
  assert.deepEqual(queue.getStats(), { running: 4, queued: 1, maxRunning: 4, maxQueued: 2 });

  releases.get(1)(new Error('fixture worker failure'));
  await assert.rejects(running[1], /fixture worker failure/);
  await nextTurn();
  assert.ok(started.includes(5), 'a failed calculation also releases its slot');
  assert.deepEqual(queue.getStats(), { running: 4, queued: 0, maxRunning: 4, maxQueued: 2 });

  const remaining = Promise.all([running[2], running[3], ...waiting]);
  for (const id of [2, 3, 4, 5]) releases.get(id)(`done-${id}`);
  assert.deepEqual(await remaining, ['done-2', 'done-3', 'done-4', 'done-5']);
  await nextTurn();
  assert.equal(peakOperations, 4);
  assert.deepEqual(queue.getStats(), { running: 0, queued: 0, maxRunning: 4, maxQueued: 2 });

  assert.equal(await queue.run(() => 'normal operation resumed'), 'normal operation resumed');
  await nextTurn();
  assert.deepEqual(queue.getStats(), { running: 0, queued: 0, maxRunning: 4, maxQueued: 2 });
});

test('scrypt queue capacity is configurable within a bounded range', () => {
  assert.equal(parseScryptQueueLimit(undefined), SCRYPT_DEFAULT_QUEUE_LIMIT);
  assert.equal(parseScryptQueueLimit(''), SCRYPT_DEFAULT_QUEUE_LIMIT);
  assert.equal(parseScryptQueueLimit('0'), 0);
  assert.equal(parseScryptQueueLimit(' 32 '), 32);
  assert.equal(parseScryptQueueLimit(String(SCRYPT_MAX_QUEUE_LIMIT)), SCRYPT_MAX_QUEUE_LIMIT);
  assert.equal(new ScryptWorkQueue().getStats().maxQueued, SCRYPT_QUEUE_LIMIT);
  assert.throws(() => parseScryptQueueLimit('-1'), /TAKECASH_SCRYPT_QUEUE_LIMIT/);
  assert.throws(() => parseScryptQueueLimit('129'), /TAKECASH_SCRYPT_QUEUE_LIMIT/);
  assert.equal(SCRYPT_QUEUE_LIMIT, parseScryptQueueLimit(process.env.TAKECASH_SCRYPT_QUEUE_LIMIT));
});

test('password scrypt work factors and missing-account dummy verification remain intact', async () => {
  const password = 'Uncommon secure account passphrase 8349';
  const derived = await hashPassword(password, { email: 'queue-test@example.test' });
  assert.deepEqual({ n: derived.n, r: derived.r, p: derived.p }, { n: 32_768, r: 8, p: 1 });
  assert.equal(derived.hash.length, 32);
  assert.equal(await verifyPassword(password, {
    password_salt: derived.salt,
    password_hash: derived.hash,
    password_n: derived.n,
    password_r: derived.r,
    password_p: derived.p,
  }), true);
  assert.equal(await verifyPassword('unmatched account passphrase 7159', null), false);
});

test('password verification accepts only the current and explicit legacy scrypt profiles', async () => {
  assert.deepEqual(CURRENT_PASSWORD_SCRYPT_PROFILE, { n: 32_768, r: 8, p: 1 });
  assert.deepEqual(SUPPORTED_PASSWORD_SCRYPT_PROFILES, [
    { n: 32_768, r: 8, p: 1 },
    { n: 16_384, r: 8, p: 1 },
  ]);
  const password = 'historical member password phrase 6104';
  const records = [];
  for (const n of [32_768, 16_384]) {
    const salt = randomBytes(16);
    const hash = scryptSync(password, salt, 32, { N: n, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    const user = { password_salt: salt, password_hash: hash, password_n: n, password_r: 8, password_p: 1 };
    records.push(user);
    assert.equal(await verifyPassword(password, user), true, `N=${n} should verify`);
    assert.equal(await verifyPassword('different historical password phrase 1190', user), false);
  }

  const current = records[0];
  const invalidRecords = [
    { ...current, password_n: 65_536 },
    { ...current, password_n: 1_048_576 },
    { ...current, password_r: 16 },
    { ...current, password_p: 2 },
    { ...current, password_n: '32768' },
    { ...current, password_salt: Buffer.alloc(15) },
    { ...current, password_hash: Buffer.alloc(31) },
  ];
  for (const invalid of invalidRecords) {
    assert.equal(await verifyPassword(password, invalid), false, 'unsupported or malformed hash metadata must fail closed');
  }
});

test('a historical N=16384 hash is upgraded only after a valid login', async (t) => {
  const { database } = temporaryDatabase(t);
  const email = 'historical-scrypt-member@example.test';
  const password = 'historical member password phrase 6104';
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32, { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const oldTimestamp = '2020-01-01T00:00:00.000Z';
  database.prepare(`
    INSERT INTO users (
      id, email, pseudonym, password_salt, password_hash, password_n, password_r, password_p,
      role, state, created_at, updated_at, email_verified_at, email_verification_required
    ) VALUES (?, ?, ?, ?, ?, 16384, 8, 1, 'member', 'active', ?, ?, ?, 0)
  `).run('historical-scrypt-member', email, 'Historical member', salt, hash, oldTimestamp, oldTimestamp, oldTimestamp);

  await assert.rejects(verifyLoginCredentials(database, {
    email, password: 'incorrect historical password phrase 2193',
  }), (error) => error.code === 'invalid_credentials');
  const afterFailure = database.prepare(`
    SELECT password_salt AS salt, password_hash AS hash, password_n AS n,
      password_r AS r, password_p AS p, updated_at AS updatedAt
    FROM users WHERE id = ?
  `).get('historical-scrypt-member');
  assert.equal(afterFailure.salt.equals(salt), true);
  assert.equal(afterFailure.hash.equals(hash), true);
  assert.deepEqual({ n: afterFailure.n, r: afterFailure.r, p: afterFailure.p, updatedAt: afterFailure.updatedAt }, {
    n: 16_384, r: 8, p: 1, updatedAt: oldTimestamp,
  });

  const authenticated = await verifyLoginCredentials(database, { email, password });
  assert.equal(authenticated.id, 'historical-scrypt-member');
  const afterSuccess = database.prepare(`
    SELECT password_salt AS salt, password_hash AS hash, password_n AS n,
      password_r AS r, password_p AS p, updated_at AS updatedAt
    FROM users WHERE id = ?
  `).get('historical-scrypt-member');
  assert.deepEqual({ n: afterSuccess.n, r: afterSuccess.r, p: afterSuccess.p }, { n: 32_768, r: 8, p: 1 });
  assert.equal(afterSuccess.salt.equals(salt), false);
  assert.equal(afterSuccess.hash.equals(hash), false);
  assert.notEqual(afterSuccess.updatedAt, oldTimestamp);
  const upgradedUser = database.prepare('SELECT * FROM users WHERE id = ?').get('historical-scrypt-member');
  assert.equal(await verifyPassword(password, upgradedUser), true);
});

test('migration 004 preserves legacy member access, leaves email unverified, and revokes old admin sessions', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'takecash-migration-004-'));
  const databasePath = path.join(root, 'legacy.sqlite');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const database = new Database(databasePath);
  database.pragma('foreign_keys = ON');
  database.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
  for (const version of [1, 2, 3]) {
    const file = path.join(process.cwd(), 'database', 'sqlite', `${String(version).padStart(3, '0')}_${[
      'initial', 'video_only_and_reviews', 'financial_controls', 'auth_security',
    ][version - 1]}.sql`);
    database.exec(readFileSync(file, 'utf8'));
    database.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)')
      .run(version, new Date().toISOString());
  }

  const memberPassword = 'legacy member long private passphrase 7419';
  const adminPassword = 'legacy admin long private passphrase 5824';
  const memberHash = await hashPassword(memberPassword, { email: 'legacy-member@example.test' });
  const adminHash = await hashPassword(adminPassword, { email: 'legacy-admin@example.test' });
  const now = Date.now();
  const timestamp = new Date(now).toISOString();
  const memberId = 'legacy-member';
  const adminId = 'legacy-admin';
  const insertUser = database.prepare(`
    INSERT INTO users (
      id, email, pseudonym, password_salt, password_hash, password_n, password_r,
      password_p, role, state, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `);
  insertUser.run(memberId, 'legacy-member@example.test', 'Legacy member', memberHash.salt, memberHash.hash,
    memberHash.n, memberHash.r, memberHash.p, 'member', timestamp, timestamp);
  insertUser.run(adminId, 'legacy-admin@example.test', 'Legacy admin', adminHash.salt, adminHash.hash,
    adminHash.n, adminHash.r, adminHash.p, 'admin', timestamp, timestamp);
  const memberToken = randomBytes(32).toString('base64url');
  const adminToken = randomBytes(32).toString('base64url');
  const insertSession = database.prepare(`
    INSERT INTO auth_sessions (id, user_id, token_hash, created_at, expires_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertSession.run('legacy-member-session', memberId, hashSessionToken(memberToken), timestamp,
    new Date(now + 60_000).toISOString(), timestamp);
  insertSession.run('legacy-admin-session', adminId, hashSessionToken(adminToken), timestamp,
    new Date(now + 60_000).toISOString(), timestamp);
  database.close();

  const migrated = openDatabase(databasePath);
  t.after(() => closeDatabase(migrated));
  assert.equal(migrated.prepare('SELECT MAX(version) AS version FROM schema_migrations').get().version, 8);
  const legacyMember = migrated.prepare('SELECT email_verified_at AS verifiedAt, email_verification_required AS required FROM users WHERE id = ?').get(memberId);
  assert.deepEqual(legacyMember, { verifiedAt: null, required: 0 });
  const login = await verifyLoginCredentials(migrated, { email: 'legacy-member@example.test', password: memberPassword });
  assert.equal(login.emailVerificationRequired, false);
  assert.equal(getSession(migrated, memberToken, { now }).user.id, memberId);
  assert.equal(getSession(migrated, adminToken, { now }), null);
  assert.notEqual(migrated.prepare('SELECT revoked_at FROM auth_sessions WHERE id = ?').get('legacy-admin-session').revoked_at, null);
});

test('password policy permits long passphrases and rejects weak, repeated, and account-derived values', async (t) => {
  const { database } = temporaryDatabase(t);
  assert.equal(validatePassword('long and uncommon passphrase 4837', { email: 'member@example.test' }), true);
  assert.equal(validatePassword('short'), false);
  assert.equal(validatePassword('passwordpassword'), false);
  assert.equal(validatePassword('aaaaaaaaaaaaaaaa'), false);
  assert.equal(validatePassword('member2026-private-pass', { email: 'member@example.test' }), false);
  assert.equal(validatePassword('safe phrase with symbols 7219', { email: 'member@example.test' }), true);

  await assert.rejects(createAdminUser(database, {
    email: 'weak@example.test', password: 'passwordpassword',
  }), (error) => error.code === 'invalid_password');
  const created = await createAdminUser(database, {
    email: 'secure@example.test', password: 'a suitably long private phrase 9082',
  });
  const stored = database.prepare('SELECT password_hash, password_salt FROM users WHERE id = ?').get(created.id);
  assert.notEqual(stored.password_hash.toString(), 'a suitably long private phrase 9082');
  assert.equal(stored.password_salt.length, 16);
});

test('administrator TOTP secrets are authenticated-encrypted; TOTP and recovery codes are one-use', async (t) => {
  const { database } = temporaryDatabase(t);
  const user = await createAdminUser(database, {
    email: 'mfa-admin@example.test', password: 'another strong admin-only phrase 1458',
  });
  const now = Date.UTC(2026, 11, 8, 12, 0, 0);
  const key = randomBytes(32);
  assert.equal(decodeMfaEncryptionKey(key.toString('base64')).equals(key), true);
  assert.equal(decodeMfaEncryptionKey(key.toString('hex')).equals(key), true);
  assert.throws(() => decodeMfaEncryptionKey('not-a-key'), /32 bytes encoded/);
  assert.throws(() => decodeMfaEncryptionKey(randomBytes(16).toString('base64')), /exactly 32 bytes/);

  const sampleSecret = randomBytes(20);
  const encrypted = encryptMfaSecret(sampleSecret, key);
  const encryptedRecord = {
    secret_ciphertext: encrypted.ciphertext,
    secret_iv: encrypted.iv,
    secret_tag: encrypted.tag,
  };
  assert.equal(decryptMfaSecret(encryptedRecord, key).equals(sampleSecret), true);
  assert.throws(() => decryptMfaSecret(encryptedRecord, randomBytes(32)));
  assert.equal(decodeBase32(encodeBase32(sampleSecret)).equals(sampleSecret), true);

  const challenge = createAdminMfaChallenge(database, user.id, 'admin_mfa_enroll', now);
  const found = findAdminMfaChallenge(database, challenge.token, 'admin_mfa_enroll', now);
  assert.equal(found.userId, user.id);
  const enrollment = beginAdminMfaEnrollment(database, user.id, key, now);
  assert.equal(enrollment.secret.length, 32);
  const secret = decodeBase32(enrollment.secret);
  const recoveryCodes = confirmAdminMfaEnrollment(database, user.id, totpCode(secret, now), key, now);
  assert.equal(recoveryCodes.length, 10);
  assert.equal(adminMfaEnabled(database, user.id), true);
  assert.equal(adminMfaRecoveryCodeCount(database, user.id), 10);
  assert.deepEqual(findAdminMfaChallenge(database, challenge.token, 'admin_mfa_enroll', now + 1), found);

  const credential = database.prepare('SELECT secret_ciphertext, secret_iv, secret_tag FROM admin_mfa_credentials WHERE user_id = ?').get(user.id);
  assert.equal(Buffer.from(credential.secret_ciphertext).equals(secret), false);
  assert.equal(decryptMfaSecret(credential, key).equals(secret), true);
  const storedRecoveryHashes = database.prepare('SELECT code_hash FROM admin_mfa_recovery_codes WHERE user_id = ?').all(user.id).map((row) => row.code_hash);
  assert.equal(storedRecoveryHashes.every((hash) => /^[a-f0-9]{64}$/i.test(hash)), true);
  assert.equal(storedRecoveryHashes.includes(recoveryCodes[0].replaceAll('-', '').toLowerCase()), false, 'recovery values are never stored as clear text');

  const nextTotp = totpCode(secret, now + 30_000);
  const verifiedTotp = verifyAdminMfa(database, user.id, { code: nextTotp }, key, now + 30_000);
  assert.equal(verifiedTotp.method, 'totp');
  assert.equal(verifyAdminMfa(database, user.id, { code: nextTotp }, key, now + 30_000), null, 'the same TOTP counter cannot be replayed');
  const usedRecovery = verifyAdminMfa(database, user.id, { recoveryCode: recoveryCodes[0] }, key, now + 31_000);
  assert.equal(usedRecovery.method, 'recovery_code');
  assert.equal(adminMfaRecoveryCodeCount(database, user.id), 9);
  assert.equal(verifyAdminMfa(database, user.id, { recoveryCode: recoveryCodes[0] }, key, now + 32_000), null, 'a recovery code cannot be reused');
});

test('e-mail verification and password recovery use one-use opaque tokens and revoke all sessions', async (t) => {
  const { database } = temporaryDatabase(t);
  const user = await registerMember(database, {
    email: 'member-recovery@example.test',
    password: 'member password phrase with 7742',
    requestId: 'test-register-member',
  });
  const legacy = await registerMember(database, {
    email: 'legacy-account@example.test',
    password: 'legacy account secure passphrase 3875',
    requestId: 'test-register-legacy',
  });
  database.prepare('UPDATE users SET email_verification_required = 0 WHERE id = ?').run(legacy.id);
  const legacyLogin = await loginMember(database, {
    email: legacy.email, password: 'legacy account secure passphrase 3875', requestId: 'test-legacy-login',
  });
  assert.equal(legacyLogin.user.emailVerificationRequired, false);
  assert.ok(getSession(database, legacyLogin.token));
  const now = Date.now();
  const verification = issueAccountSecurityToken(database, {
    userId: user.id, purpose: 'email_verification', now, ttlMs: 60_000,
  });
  const tokenRow = database.prepare("SELECT token_hash FROM auth_security_tokens WHERE user_id = ? AND purpose = 'email_verification'").get(user.id);
  assert.notEqual(tokenRow.token_hash, verification.token);
  await assert.rejects(verifyLoginCredentials(database, {
    email: user.email, password: 'member password phrase with 7742',
  }), (error) => error.code === 'email_verification_required');
  assert.deepEqual(verifyEmailAddress(database, verification.token, {
    requestId: 'test-verify-email', now: now + 1,
  }), { userId: user.id, alreadyVerified: false });
  assert.equal(verifyEmailAddress(database, verification.token, { requestId: 'replay', now: now + 2 }), null);

  const login = await loginMember(database, {
    email: user.email, password: 'member password phrase with 7742', requestId: 'test-login', now: now + 3,
  });
  assert.ok(getSession(database, login.token, { now: now + 4 }));
  const recovery = issueAccountSecurityToken(database, {
    userId: user.id, purpose: 'password_recovery', now: now + 5, ttlMs: 60_000,
  });
  const recovered = await completePasswordRecovery(database, {
    token: recovery.token,
    password: 'a newly chosen secure recovery phrase 8361',
    requestId: 'test-password-recovery',
    now: now + 6,
  });
  assert.deepEqual(recovered, { userId: user.id, email: user.email });
  assert.equal(getSession(database, login.token, { now: now + 7 }), null);
  assert.equal(await completePasswordRecovery(database, {
    token: recovery.token, password: 'yet another secure recovery phrase 9627',
    requestId: 'replay-recovery', now: now + 8,
  }), null);
  assert.equal((await verifyLoginCredentials(database, {
    email: user.email, password: 'a newly chosen secure recovery phrase 8361',
  })).id, user.id);
});

test('email verification tokens are hashed, expired, one-use, and reissued tokens revoke their predecessors', async (t) => {
  const { database } = temporaryDatabase(t);
  const user = await registerMember(database, {
    email: 'verification-token@example.test',
    password: 'verified address account passphrase 7126',
    requestId: 'verification-token-member',
  });
  const now = Date.now();
  const first = issueAccountSecurityToken(database, {
    userId: user.id, purpose: 'email_verification', now, ttlMs: 60_000,
  });
  const firstRow = database.prepare("SELECT token_hash, consumed_at AS consumedAt FROM auth_security_tokens WHERE purpose = 'email_verification' AND user_id = ?").get(user.id);
  assert.notEqual(firstRow.token_hash, first.token);
  const second = issueAccountSecurityToken(database, {
    userId: user.id, purpose: 'email_verification', now: now + 1, ttlMs: 60_000,
  });
  assert.ok(database.prepare('SELECT consumed_at FROM auth_security_tokens WHERE token_hash = ?').get(firstRow.token_hash).consumed_at);
  assert.equal(verifyEmailAddress(database, first.token, { now: now + 2, requestId: 'old-email-token' }), null);

  const expired = issueAccountSecurityToken(database, {
    userId: user.id, purpose: 'email_verification', now: now + 3, ttlMs: 1000,
  });
  assert.equal(verifyEmailAddress(database, second.token, { now: now + 4, requestId: 'reissued-email-token' }), null);
  assert.equal(verifyEmailAddress(database, expired.token, { now: now + 1003, requestId: 'expired-email-token' }), null);
  assert.equal(database.prepare('SELECT email_verified_at FROM users WHERE id = ?').get(user.id).email_verified_at, null);

  const final = issueAccountSecurityToken(database, {
    userId: user.id, purpose: 'email_verification', now: now + 2000, ttlMs: 60_000,
  });
  assert.deepEqual(verifyEmailAddress(database, final.token, { now: now + 2001, requestId: 'valid-email-token' }), {
    userId: user.id, alreadyVerified: false,
  });
  assert.equal(verifyEmailAddress(database, final.token, { now: now + 2002, requestId: 'replayed-email-token' }), null);

  const firstRecovery = issueAccountSecurityToken(database, {
    userId: user.id, purpose: 'password_recovery', now: now + 3000, ttlMs: 60_000,
  });
  const firstRecoveryHash = database.prepare("SELECT token_hash FROM auth_security_tokens WHERE user_id = ? AND purpose = 'password_recovery' AND consumed_at IS NULL").get(user.id).token_hash;
  const secondRecovery = issueAccountSecurityToken(database, {
    userId: user.id, purpose: 'password_recovery', now: now + 3001, ttlMs: 60_000,
  });
  assert.notEqual(firstRecoveryHash, firstRecovery.token);
  assert.ok(database.prepare('SELECT consumed_at FROM auth_security_tokens WHERE token_hash = ?').get(firstRecoveryHash).consumed_at);
  assert.equal(await completePasswordRecovery(database, {
    token: firstRecovery.token, password: 'secure recovery replacement phrase 1937',
    requestId: 'old-recovery-token', now: now + 3002,
  }), null);
  assert.ok(secondRecovery.token, 'a fresh recovery token is issued after revoking its predecessor');
  const expiringRecovery = issueAccountSecurityToken(database, {
    userId: user.id, purpose: 'password_recovery', now: now + 4000, ttlMs: 1000,
  });
  assert.equal(await completePasswordRecovery(database, {
    token: expiringRecovery.token, password: 'another safe recovery passphrase 4271',
    requestId: 'expired-recovery-token', now: now + 5000,
  }), null);
});

test('email changes keep the current address until a fresh one-use token is confirmed and preserve sessions', async (t) => {
  const { database } = temporaryDatabase(t);
  const password = 'email owner private account phrase 2064';
  const user = await registerMember(database, {
    email: 'current-address@example.test', password, requestId: 'email-change-member',
  });
  const now = Date.now();
  database.prepare('UPDATE users SET email_verification_required = 0, email_verified_at = ? WHERE id = ?')
    .run(new Date(now - 1000).toISOString(), user.id);
  const session = createAuthenticatedSession(database, {
    userId: user.id, requestId: 'email-change-session', now,
  });

  const first = await issueEmailChangeToken(database, {
    userId: user.id, email: 'stale-address@example.test', currentPassword: password,
    requestId: 'email-change-first', now, ttlMs: 60_000,
  });
  const firstHash = database.prepare('SELECT token_hash FROM auth_email_change_tokens WHERE user_id = ?').get(user.id).token_hash;
  assert.notEqual(firstHash, first.token);
  assert.equal(database.prepare('SELECT email FROM users WHERE id = ?').get(user.id).email, user.email);
  assert.equal(database.prepare('SELECT email_verified_at FROM users WHERE id = ?').get(user.id).email_verified_at, new Date(now - 1000).toISOString());

  const second = await issueEmailChangeToken(database, {
    userId: user.id, email: 'confirmed-address@example.test', currentPassword: password,
    requestId: 'email-change-second', now: now + 1, ttlMs: 60_000,
  });
  assert.ok(database.prepare('SELECT consumed_at FROM auth_email_change_tokens WHERE token_hash = ?').get(firstHash).consumed_at);
  assert.equal(completeEmailChange(database, first.token, { now: now + 2, requestId: 'stale-email-change' }), null);
  assert.equal(database.prepare('SELECT email FROM users WHERE id = ?').get(user.id).email, user.email);

  assert.deepEqual(completeEmailChange(database, second.token, {
    now: now + 2, requestId: 'confirm-email-change',
  }), {
    userId: user.id, previousEmail: user.email, email: 'confirmed-address@example.test',
  });
  const changed = database.prepare('SELECT email, email_verified_at AS verifiedAt, email_verification_required AS required FROM users WHERE id = ?').get(user.id);
  assert.equal(changed.email, 'confirmed-address@example.test');
  assert.equal(changed.verifiedAt, new Date(now + 2).toISOString());
  assert.equal(changed.required, 0);
  assert.equal(getSession(database, session.token, { now: now + 3 }).user.email, changed.email);
  assert.equal(completeEmailChange(database, second.token, { now: now + 4, requestId: 'replay-email-change' }), null);

  const expired = await issueEmailChangeToken(database, {
    userId: user.id, email: 'expired-address@example.test', currentPassword: password,
    requestId: 'email-change-expired', now: now + 10, ttlMs: 1000,
  });
  assert.equal(completeEmailChange(database, expired.token, { now: now + 1010, requestId: 'expired-email-change' }), null);
  assert.equal(database.prepare('SELECT email FROM users WHERE id = ?').get(user.id).email, changed.email);
});

test('persistent rate limits and privacy-minimized security events survive database reopen', (t) => {
  const { database, databasePath } = temporaryDatabase(t);
  const fingerprint = 'ab'.repeat(32);
  const now = Date.UTC(2026, 11, 8, 12, 0, 0);
  assert.equal(consumePersistentRateLimit(database, 'login-source', fingerprint, {
    limit: 2, windowMs: 60_000, now,
  }).allowed, true);
  assert.equal(consumePersistentRateLimit(database, 'login-source', fingerprint, {
    limit: 2, windowMs: 60_000, now: now + 1,
  }).allowed, true);
  assert.equal(consumePersistentRateLimit(database, 'login-source', fingerprint, {
    limit: 2, windowMs: 60_000, now: now + 2,
  }).allowed, false);
  assert.equal(consumePersistentRateLimit(database, 'login-source', fingerprint, {
    limit: 2, windowMs: 60_000, now: now + 60_000,
  }).allowed, true);

  appendSecurityEvent(database, {
    eventType: 'auth.test_security_event', severity: 'warning',
    sourceHash: fingerprint, subjectHash: 'cd'.repeat(32),
    userAgentHash: 'ef'.repeat(32), requestId: 'security-test-request', now,
  });
  assert.throws(() => database.prepare("UPDATE security_events SET severity = 'info'").run(), /append-only/);
  assert.throws(() => database.prepare('DELETE FROM security_events').run(), /append-only/);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM auth_rate_limits WHERE key_hash = ?').get(fingerprint).count, 1);

  closeDatabase(database);
  const reopened = openDatabase(databasePath);
  t.after(() => closeDatabase(reopened));
  const existing = reopened.prepare('SELECT attempts FROM auth_rate_limits WHERE scope = ? AND key_hash = ?')
    .get('login-source', fingerprint);
  assert.equal(existing.attempts, 1, 'the next window state persisted across close and reopen');
  assert.equal(reopened.prepare('SELECT COUNT(*) AS count FROM security_events WHERE request_id = ?').get('security-test-request').count, 1);
});

test('member and administrator sessions have bounded lifetimes', () => {
  const now = Date.UTC(2026, 11, 8);
  assert.equal(Date.parse(sessionExpiry(now, 'admin')) - now, ADMIN_SESSION_TTL_MS);
  assert.equal(Date.parse(sessionExpiry(now, 'member')) - now, 7 * 24 * 60 * 60 * 1000);
});
