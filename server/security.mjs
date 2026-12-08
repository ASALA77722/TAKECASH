import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const SCRYPT = Object.freeze({ N: 32_768, r: 8, p: 1, keylen: 32, maxmem: 64 * 1024 * 1024 });
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const ADMIN_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
export const SCRYPT_MAX_CONCURRENT = 4;
export const SCRYPT_DEFAULT_QUEUE_LIMIT = 32;
export const SCRYPT_MAX_QUEUE_LIMIT = 128;
const COMMON_PASSWORDS = new Set([
  'passwordpassword', 'password123456', '12345678901234', 'qwertyuiopasdf',
  'letmeinletmein', 'adminadminadmin', 'iloveyouiloveyou',
]);

export function parseScryptQueueLimit(value = process.env.TAKECASH_SCRYPT_QUEUE_LIMIT) {
  if (value === undefined || value === null) return SCRYPT_DEFAULT_QUEUE_LIMIT;
  const normalized = String(value).trim();
  if (normalized === '') return SCRYPT_DEFAULT_QUEUE_LIMIT;
  if (!/^(0|[1-9][0-9]*)$/.test(normalized)) {
    throw new Error(`TAKECASH_SCRYPT_QUEUE_LIMIT must be an integer from 0 to ${SCRYPT_MAX_QUEUE_LIMIT}.`);
  }
  const limit = Number(normalized);
  if (!Number.isSafeInteger(limit) || limit > SCRYPT_MAX_QUEUE_LIMIT) {
    throw new Error(`TAKECASH_SCRYPT_QUEUE_LIMIT must be an integer from 0 to ${SCRYPT_MAX_QUEUE_LIMIT}.`);
  }
  return limit;
}

export const SCRYPT_QUEUE_LIMIT = parseScryptQueueLimit();

export class ScryptQueueFullError extends Error {
  constructor() {
    super('Le service d’authentification est temporairement saturé. Réessaie dans un instant.');
    this.name = 'ScryptQueueFullError';
    this.code = 'SCRYPT_QUEUE_FULL';
    this.status = 503;
  }
}

export class ScryptWorkQueue {
  #maxRunning;
  #maxQueued;
  #running = 0;
  #waiting = [];

  constructor({ maxRunning = SCRYPT_MAX_CONCURRENT, maxQueued = SCRYPT_QUEUE_LIMIT } = {}) {
    if (!Number.isSafeInteger(maxRunning) || maxRunning < 1) {
      throw new RangeError('Scrypt work queue maxRunning must be a positive safe integer.');
    }
    if (!Number.isSafeInteger(maxQueued) || maxQueued < 0) {
      throw new RangeError('Scrypt work queue maxQueued must be a non-negative safe integer.');
    }
    this.#maxRunning = maxRunning;
    this.#maxQueued = maxQueued;
  }

  run(operation) {
    if (typeof operation !== 'function') return Promise.reject(new TypeError('Scrypt queue operations must be functions.'));
    if (this.#running < this.#maxRunning) {
      this.#running += 1;
      return new Promise((resolve, reject) => this.#start({ operation, resolve, reject }));
    }
    if (this.#waiting.length >= this.#maxQueued) return Promise.reject(new ScryptQueueFullError());
    return new Promise((resolve, reject) => this.#waiting.push({ operation, resolve, reject }));
  }

  #start(job) {
    Promise.resolve()
      .then(job.operation)
      .then(job.resolve, job.reject)
      .finally(() => {
        const next = this.#waiting.shift();
        if (next) this.#start(next);
        else this.#running -= 1;
      });
  }

  getStats() {
    return Object.freeze({
      running: this.#running,
      queued: this.#waiting.length,
      maxRunning: this.#maxRunning,
      maxQueued: this.#maxQueued,
    });
  }
}

const DUMMY_SALT = Buffer.alloc(16, 0xa5);
const DUMMY_HASH = await scryptAsync('takecash-invalid-user-constant', DUMMY_SALT, SCRYPT.keylen, SCRYPT);
const scryptQueue = new ScryptWorkQueue({
  maxRunning: SCRYPT_MAX_CONCURRENT,
  maxQueued: SCRYPT_QUEUE_LIMIT,
});

function boundedScrypt(password, salt, length, options) {
  return scryptQueue.run(() => scryptAsync(password, salt, length, options));
}

export const SESSION_TTL_SECONDS = SESSION_TTL_MS / 1000;

export function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

export function validatePassword(value, { email = null } = {}) {
  if (typeof value !== 'string') return false;
  const byteLength = Buffer.byteLength(value, 'utf8');
  if (value.length < 14 || value.length > 128 || byteLength > 512) return false;
  const normalized = value.trim().toLowerCase();
  if (COMMON_PASSWORDS.has(normalized) || /(.)\1{7,}/u.test(normalized)) return false;
  const localPart = typeof email === 'string' ? email.trim().toLowerCase().split('@')[0] : '';
  if (localPart.length >= 4 && normalized.includes(localPart)) return false;
  return true;
}

export async function hashPassword(password, { email = null } = {}) {
  if (!validatePassword(password, { email })) throw new Error('Password must be between 14 and 128 characters and must not contain common or account-derived values.');
  const salt = randomBytes(16);
  const hash = await boundedScrypt(password, salt, SCRYPT.keylen, SCRYPT);
  return { salt, hash: Buffer.from(hash), n: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p };
}

export async function verifyPassword(password, user) {
  const salt = user?.password_salt ? Buffer.from(user.password_salt) : DUMMY_SALT;
  const expected = user?.password_hash ? Buffer.from(user.password_hash) : Buffer.from(DUMMY_HASH);
  const n = Number(user?.password_n) || SCRYPT.N;
  const r = Number(user?.password_r) || SCRYPT.r;
  const p = Number(user?.password_p) || SCRYPT.p;
  if (n !== SCRYPT.N || r !== SCRYPT.r || p !== SCRYPT.p || expected.length !== SCRYPT.keylen || salt.length !== 16) return false;
  const safePassword = typeof password === 'string' && Buffer.byteLength(password, 'utf8') <= 512 ? password : '';
  const params = { N: n, r, p, keylen: expected.length, maxmem: 64 * 1024 * 1024 };
  let actual;
  try {
    actual = Buffer.from(await boundedScrypt(safePassword, salt, expected.length, params));
  } catch (error) {
    if (error instanceof ScryptQueueFullError) throw error;
    return false;
  }
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function hashSessionToken(token) {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function createSessionToken() {
  return randomBytes(32).toString('base64url');
}

export function createId() {
  return randomUUID();
}

export function sessionExpiry(now = Date.now(), role = 'member') {
  const ttl = role === 'admin' ? ADMIN_SESSION_TTL_MS : SESSION_TTL_MS;
  return new Date(now + ttl).toISOString();
}

export function nowIso() {
  return new Date().toISOString();
}
