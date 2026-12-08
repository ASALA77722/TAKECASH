import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const TOTP_WINDOW = 1;
const ENROLLMENT_TTL_MS = 10 * 60 * 1000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MFA_AAD = Buffer.from('takecash-admin-totp-v1', 'utf8');

export class MfaError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'MfaError';
    this.code = code;
    this.status = status;
  }
}

export function decodeMfaEncryptionKey(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new MfaError('mfa_key_missing', 'TAKECASH_MFA_ENCRYPTION_KEY is required to use administrator MFA.', 503);
  }
  const text = value.trim();
  let key;
  if (/^[a-f0-9]{64}$/i.test(text)) {
    key = Buffer.from(text, 'hex');
  } else {
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) {
      throw new MfaError('mfa_key_invalid', 'The MFA encryption key must be 32 bytes encoded as base64 or 64 hexadecimal characters.', 503);
    }
    key = Buffer.from(text, 'base64');
    const canonical = key.toString('base64').replace(/=+$/, '');
    if (canonical !== text.replace(/=+$/, '')) {
      throw new MfaError('mfa_key_invalid', 'The MFA encryption key is not valid base64.', 503);
    }
  }
  if (key.length !== 32) {
    throw new MfaError('mfa_key_invalid', 'The MFA encryption key must decode to exactly 32 bytes.', 503);
  }
  return key;
}

export function encodeBase32(input) {
  const bytes = Buffer.from(input);
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function decodeBase32(value) {
  if (typeof value !== 'string' || !/^[A-Z2-7]+$/i.test(value)) throw new TypeError('Invalid base32 value.');
  let bits = 0;
  let accumulator = 0;
  const bytes = [];
  for (const character of value.toUpperCase()) {
    accumulator = (accumulator << 5) | BASE32_ALPHABET.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bytes.push((accumulator >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function createTotpSecret() {
  return randomBytes(20);
}

function totpAtCounter(secret, counter) {
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', secret).update(counterBuffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24)
    | ((digest[offset + 1] & 0xff) << 16)
    | ((digest[offset + 2] & 0xff) << 8)
    | (digest[offset + 3] & 0xff);
  return String(binary % (10 ** TOTP_DIGITS)).padStart(TOTP_DIGITS, '0');
}

export function totpCode(secret, timestampMs = Date.now()) {
  return totpAtCounter(secret, Math.floor(timestampMs / 1000 / TOTP_PERIOD_SECONDS));
}

export function verifyTotp(secret, code, { now = Date.now(), lastCounter = -1, window = TOTP_WINDOW } = {}) {
  if (!Buffer.isBuffer(secret) || !/^\d{6}$/.test(String(code ?? '')) || !Number.isSafeInteger(now)) return null;
  const currentCounter = Math.floor(now / 1000 / TOTP_PERIOD_SECONDS);
  for (let offset = -window; offset <= window; offset += 1) {
    const counter = currentCounter + offset;
    if (counter <= lastCounter || counter < 0) continue;
    const expected = Buffer.from(totpAtCounter(secret, counter), 'ascii');
    const supplied = Buffer.from(String(code), 'ascii');
    if (timingSafeEqual(expected, supplied)) return counter;
  }
  return null;
}

export function encryptMfaSecret(secret, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(MFA_AAD);
  const ciphertext = Buffer.concat([cipher.update(secret), cipher.final()]);
  return { ciphertext, iv, tag: cipher.getAuthTag() };
}

export function decryptMfaSecret(record, key) {
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(record.secret_iv));
  decipher.setAAD(MFA_AAD);
  decipher.setAuthTag(Buffer.from(record.secret_tag));
  return Buffer.concat([decipher.update(Buffer.from(record.secret_ciphertext)), decipher.final()]);
}

export function hashChallengeToken(token) {
  return createHash('sha256').update(`takecash-admin-challenge-v1:${token}`, 'utf8').digest('hex');
}

export function createAdminMfaChallenge(database, userId, challengeType, now = Date.now()) {
  if (!['admin_mfa_login', 'admin_mfa_enroll'].includes(challengeType)) throw new TypeError('Invalid administrator challenge type.');
  const user = database.prepare("SELECT id FROM users WHERE id = ? AND role = 'admin' AND state = 'active'").get(userId);
  if (!user) throw new MfaError('admin_required', 'An active administrator is required.', 403);
  const timestamp = new Date(now).toISOString();
  const expiresAt = new Date(now + CHALLENGE_TTL_MS).toISOString();
  const token = randomBytes(32).toString('base64url');
  database.transaction(() => {
    database.prepare(`
      DELETE FROM auth_challenges
      WHERE expires_at <= ? OR (consumed_at IS NOT NULL AND consumed_at <= ?)
    `).run(timestamp, new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString());
    database.prepare(`
      UPDATE auth_challenges SET consumed_at = ?
      WHERE user_id = ? AND challenge_type = ? AND consumed_at IS NULL
    `).run(timestamp, userId, challengeType);
    database.prepare(`
      INSERT INTO auth_challenges (id, user_id, challenge_type, token_hash, attempts, created_at, expires_at)
      VALUES (?, ?, ?, ?, 0, ?, ?)
    `).run(randomUUID(), userId, challengeType, hashChallengeToken(token), timestamp, expiresAt);
  }).immediate();
  return { token, expiresAt };
}

export function findAdminMfaChallenge(database, token, challengeType, now = Date.now()) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 100) return null;
  return database.prepare(`
    SELECT challenges.id, challenges.user_id AS userId, challenges.challenge_type AS challengeType,
      challenges.attempts, challenges.expires_at AS expiresAt,
      users.email, users.pseudonym, users.role, users.state, users.created_at AS createdAt
    FROM auth_challenges AS challenges
    JOIN users ON users.id = challenges.user_id
    WHERE challenges.token_hash = ? AND challenges.challenge_type = ?
      AND challenges.consumed_at IS NULL AND challenges.attempts < 5
      AND challenges.expires_at > ? AND users.role = 'admin' AND users.state = 'active'
  `).get(hashChallengeToken(token), challengeType, new Date(now).toISOString()) ?? null;
}

export function failAdminMfaChallenge(database, challengeId, now = Date.now()) {
  const timestamp = new Date(now).toISOString();
  return database.prepare(`
    UPDATE auth_challenges SET attempts = attempts + 1,
      consumed_at = CASE WHEN attempts + 1 >= 5 THEN ? ELSE consumed_at END
    WHERE id = ? AND consumed_at IS NULL AND attempts < 5
  `).run(timestamp, challengeId).changes === 1;
}

export function consumeAdminMfaChallenge(database, challengeId, now = Date.now()) {
  const timestamp = new Date(now).toISOString();
  return database.prepare(`
    UPDATE auth_challenges SET consumed_at = ?
    WHERE id = ? AND consumed_at IS NULL AND attempts < 5
  `).run(timestamp, challengeId).changes === 1;
}

export function adminMfaEnabled(database, userId) {
  return Boolean(database.prepare(`
    SELECT 1 FROM admin_mfa_credentials
    WHERE user_id = ? AND enabled_at IS NOT NULL
  `).get(userId));
}

export function beginAdminMfaEnrollment(database, userId, key, now = Date.now()) {
  if (adminMfaEnabled(database, userId)) throw new MfaError('mfa_already_enabled', 'Administrator MFA is already enabled.', 409);
  const secret = createTotpSecret();
  const encrypted = encryptMfaSecret(secret, key);
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + ENROLLMENT_TTL_MS).toISOString();
  database.prepare(`
    INSERT INTO admin_mfa_pending_enrollments
      (user_id, secret_ciphertext, secret_iv, secret_tag, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      secret_ciphertext = excluded.secret_ciphertext,
      secret_iv = excluded.secret_iv,
      secret_tag = excluded.secret_tag,
      created_at = excluded.created_at,
      expires_at = excluded.expires_at
  `).run(userId, encrypted.ciphertext, encrypted.iv, encrypted.tag, createdAt, expiresAt);
  return { secret: encodeBase32(secret), expiresAt };
}

function createRecoveryCode() {
  const canonical = randomBytes(16).toString('hex').toUpperCase();
  return {
    canonical,
    formatted: canonical.match(/.{1,4}/g).join('-'),
    hash: createHash('sha256').update(`takecash-admin-recovery-v1:${canonical}`, 'utf8').digest('hex'),
  };
}

function normalizeRecoveryCode(value) {
  if (typeof value !== 'string') return '';
  const normalized = value.replace(/[^a-f\d]/gi, '').toUpperCase();
  return /^[A-F0-9]{32}$/.test(normalized) ? normalized : '';
}

function recoveryHash(value) {
  const normalized = normalizeRecoveryCode(value);
  return normalized ? createHash('sha256').update(`takecash-admin-recovery-v1:${normalized}`, 'utf8').digest('hex') : '';
}

export function confirmAdminMfaEnrollment(database, userId, code, key, now = Date.now()) {
  const nowIso = new Date(now).toISOString();
  const recoveryCodes = Array.from({ length: 10 }, createRecoveryCode);
  const outcome = database.transaction(() => {
    const user = database.prepare("SELECT id FROM users WHERE id = ? AND role = 'admin' AND state = 'active'").get(userId);
    if (!user) throw new MfaError('admin_required', 'An active administrator is required.', 403);
    const pending = database.prepare('SELECT * FROM admin_mfa_pending_enrollments WHERE user_id = ?').get(userId);
    if (!pending || Date.parse(pending.expires_at) <= now) throw new MfaError('mfa_enrollment_expired', 'Administrator MFA enrollment has expired. Start again.', 410);
    if (adminMfaEnabled(database, userId)) throw new MfaError('mfa_already_enabled', 'Administrator MFA is already enabled.', 409);
    const secret = decryptMfaSecret(pending, key);
    const counter = verifyTotp(secret, code, { now, lastCounter: -1 });
    if (counter === null) return { ok: false };

    const encrypted = {
      secret_ciphertext: pending.secret_ciphertext,
      secret_iv: pending.secret_iv,
      secret_tag: pending.secret_tag,
    };
    database.prepare(`
      INSERT INTO admin_mfa_credentials
        (user_id, secret_ciphertext, secret_iv, secret_tag, enabled_at, last_totp_counter, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        secret_ciphertext = excluded.secret_ciphertext,
        secret_iv = excluded.secret_iv,
        secret_tag = excluded.secret_tag,
        enabled_at = excluded.enabled_at,
        last_totp_counter = excluded.last_totp_counter,
        updated_at = excluded.updated_at
    `).run(userId, encrypted.secret_ciphertext, encrypted.secret_iv, encrypted.secret_tag, nowIso, counter, nowIso, nowIso);
    database.prepare('DELETE FROM admin_mfa_pending_enrollments WHERE user_id = ?').run(userId);
    database.prepare('DELETE FROM admin_mfa_recovery_codes WHERE user_id = ?').run(userId);
    const insertCode = database.prepare(`
      INSERT INTO admin_mfa_recovery_codes (user_id, code_hash, created_at)
      VALUES (?, ?, ?)
    `);
    for (const item of recoveryCodes) insertCode.run(userId, item.hash, nowIso);
    return { ok: true, counter };
  }).immediate();

  return outcome.ok ? recoveryCodes.map((item) => item.formatted) : null;
}

export function verifyAdminMfa(database, userId, { code, recoveryCode }, key, now = Date.now()) {
  const nowIso = new Date(now).toISOString();
  return database.transaction(() => {
    const credential = database.prepare(`
      SELECT * FROM admin_mfa_credentials
      WHERE user_id = ? AND enabled_at IS NOT NULL
    `).get(userId);
    if (!credential) return null;

    const secret = decryptMfaSecret(credential, key);
    const counter = verifyTotp(secret, code, { now, lastCounter: credential.last_totp_counter });
    if (counter !== null) {
      const changed = database.prepare(`
        UPDATE admin_mfa_credentials SET last_totp_counter = ?, updated_at = ?
        WHERE user_id = ? AND last_totp_counter < ? AND enabled_at IS NOT NULL
      `).run(counter, nowIso, userId, counter).changes;
      if (changed === 1) return { method: 'totp', counter };
      return null;
    }

    const codeHash = recoveryHash(recoveryCode);
    if (!codeHash) return null;
    const used = database.prepare(`
      UPDATE admin_mfa_recovery_codes SET used_at = ?
      WHERE user_id = ? AND code_hash = ? AND used_at IS NULL
    `).run(nowIso, userId, codeHash).changes;
    return used === 1 ? { method: 'recovery_code', counter: null } : null;
  }).immediate();
}

export function totpProvisioningUri(secret, accountName, issuer = 'TAKECASH') {
  const label = `${issuer}:${accountName}`;
  const query = new URLSearchParams({
    secret: encodeBase32(secret),
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${query.toString()}`;
}

export function formatTotpSecret(secret) {
  const encoded = encodeBase32(secret);
  return encoded.match(/.{1,4}/g)?.join(' ') ?? encoded;
}

export function adminMfaRecoveryCodeCount(database, userId) {
  return database.prepare(`
    SELECT COUNT(*) AS count FROM admin_mfa_recovery_codes
    WHERE user_id = ? AND used_at IS NULL
  `).get(userId).count;
}

export { CHALLENGE_TTL_MS };
