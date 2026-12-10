import { createHash, timingSafeEqual } from 'node:crypto';

const MINIMUM_PASSWORD_BYTES = 24;
const MAXIMUM_CREDENTIAL_HEADER_BYTES = 8192;

function digest(value) {
  return createHash('sha256').update(value).digest();
}

export function createPrivateDemoAccess(env = process.env) {
  const enabled = env.TAKECASH_PRIVATE_DEMO === 'true';
  const username = env.TAKECASH_PRIVATE_DEMO_USER;
  const password = env.TAKECASH_PRIVATE_DEMO_PASSWORD;

  if (!enabled) {
    if (username !== undefined || password !== undefined) {
      throw new Error('Private-demo access credentials require TAKECASH_PRIVATE_DEMO=true.');
    }
    return null;
  }

  if (typeof username !== 'string' || username.trim().length < 3 || username !== username.trim()
    || username.length > 64 || Buffer.byteLength(username, 'utf8') > 128
    || username.includes(':') || /[\u0000-\u001f\u007f]/u.test(username)) {
    throw new Error('TAKECASH_PRIVATE_DEMO_USER must be 3–64 characters and contain no colon or control characters.');
  }
  if (typeof password !== 'string' || Buffer.byteLength(password, 'utf8') < MINIMUM_PASSWORD_BYTES
    || Buffer.byteLength(password, 'utf8') > 512 || /[\u0000\r\n]/u.test(password)) {
    throw new Error(`TAKECASH_PRIVATE_DEMO_PASSWORD must contain ${MINIMUM_PASSWORD_BYTES}–512 UTF-8 bytes and no control characters.`);
  }
  if (env.NODE_ENV === 'production'
    && (env.TAKECASH_COOKIE_SECURE !== 'true' || env.TAKECASH_TRUST_PROXY !== 'true')) {
    throw new Error('Production private-demo access requires secure cookies and the validated HTTPS proxy.');
  }
  if (env.TAKECASH_ENABLE_MEMBER_REGISTRATION === 'true') {
    throw new Error('Public member registration must remain disabled in the private demo.');
  }
  if (env.TAKECASH_AUTO_START_FIRST_CYCLE === 'true') {
    throw new Error('The private demo must not automatically start a real contest cycle.');
  }

  return Object.freeze({
    usernameHash: digest(Buffer.from(username, 'utf8')),
    passwordHash: digest(Buffer.from(password, 'utf8')),
  });
}

export function isPrivateDemoAuthorized(authorizationHeader, access) {
  if (!access) return true;
  if (typeof authorizationHeader !== 'string' || authorizationHeader.length > MAXIMUM_CREDENTIAL_HEADER_BYTES) return false;

  const separator = authorizationHeader.indexOf(' ');
  if (separator < 0 || authorizationHeader.slice(0, separator).toLowerCase() !== 'basic') return false;
  const encoded = authorizationHeader.slice(separator + 1).trim();
  if (!encoded || !/^[a-zA-Z0-9+/]*={0,2}$/u.test(encoded)) return false;

  const decoded = Buffer.from(encoded, 'base64');
  const canonical = decoded.toString('base64').replace(/=+$/u, '');
  if (canonical !== encoded.replace(/=+$/u, '')) return false;

  const delimiter = decoded.indexOf(0x3a);
  const username = delimiter > 0 ? decoded.subarray(0, delimiter) : Buffer.alloc(0);
  const password = delimiter > 0 ? decoded.subarray(delimiter + 1) : Buffer.alloc(0);
  const usernameMatches = timingSafeEqual(digest(username), access.usernameHash);
  const passwordMatches = timingSafeEqual(digest(password), access.passwordHash);
  return delimiter > 0 && usernameMatches && passwordMatches;
}

export function challengePrivateDemoAccess(response) {
  const body = Buffer.from('Accès privé requis.');
  response.writeHead(401, {
    'WWW-Authenticate': 'Basic realm="TAKECASH private demo", charset="UTF-8"',
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': String(body.length),
    'Cache-Control': 'no-store',
  });
  response.end(body);
}
