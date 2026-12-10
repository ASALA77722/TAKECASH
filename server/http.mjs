import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { constants as fsConstants, createReadStream, fstatSync, openSync, readSync, realpathSync, statSync, closeSync } from 'node:fs';
import { createServer } from 'node:http';
import { isIP } from 'node:net';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { performance } from 'node:perf_hooks';
import { parse as parseUrl } from 'node:url';
import {
  AuthError,
  completeEmailChange,
  completePasswordRecovery,
  createAuthenticatedSession,
  getSession,
  hashAccountSecurityToken,
  hashEmailChangeToken,
  issueAccountSecurityToken,
  issueEmailChangeToken,
  logoutSession,
  revokeAccountSecurityToken,
  revokeAccountSecurityTokenByHash,
  revokeEmailChangeToken,
  revokeEmailChangeTokenByHash,
  registerMember,
  verifyEmailAddress,
  verifyLoginCredentials,
} from './auth.mjs';
import {
  MfaError,
  adminMfaEnabled,
  beginAdminMfaEnrollment,
  confirmAdminMfaEnrollment,
  consumeAdminMfaChallenge,
  decodeBase32,
  createAdminMfaChallenge,
  decodeMfaEncryptionKey,
  failAdminMfaChallenge,
  findAdminMfaChallenge,
  formatTotpSecret,
  totpProvisioningUri,
  verifyAdminMfa,
} from './admin-mfa.mjs';
import { getAdminUsers } from './admin-service.mjs';
import { appendAudit, latestAuditEntries } from './audit.mjs';
import {
  appendSecurityEvent,
  checkPersistentRateLimit,
  clearPersistentLoginFailures,
  clearPersistentRateLimit,
  consumePersistentRateLimit,
  keyedFingerprint,
  latestSecurityEvents,
  recordPersistentLoginFailure,
} from './security-controls.mjs';
import { readEmailExpirationConfig } from './email/expiry.mjs';
import { createSecurityEmailService, parseEmailSendTimeoutMs } from './email/service.mjs';
import {
  completeAccountDeletionRequest,
  createAccountDeletionRequest,
  exportOwnAccountData,
  getAdminDeletionRequests,
  getOwnDeletionRequests,
  reviewAccountDeletionRequest,
  withdrawAccountDeletionRequest,
} from './privacy-service.mjs';
import { isPathWithin, resolvePathWithExistingAncestor } from './path-safety.mjs';
import { challengePrivateDemoAccess, createPrivateDemoAccess, isPrivateDemoAuthorized } from './private-demo-access.mjs';
import { getSyntheticPreviewLeaderboard } from './synthetic-preview.mjs';
import {
  addFinancialEvidenceRevision,
  addFundingPoolEvidenceRevision,
  createFinancialReconciliation,
  createFundingPoolReconciliation,
  createFinancialReceiptReversal,
  fundCycleRewards,
  getAdminFinancialOverview,
  reviewFinancialReceiptReversal,
  reviewFinancialReconciliation,
  reviewFundingPoolReconciliation,
} from './financial-service.mjs';
import {
  applyVerifiedEventCorrection,
  approveContestFinalization,
  createDispute,
  finalizeExpiredContests,
  getAdminLeaderboardOverview,
  getAdminRecentEvents,
  getCurrentLeaderboard,
  getLeaderboardHistory,
  getPublicLeaderboard,
  getMemberVideoHistory,
  resolveDispute,
  startInitialContest,
} from './leaderboard-service.mjs';

const MAX_BODY_BYTES = 16 * 1024;
const API_PREFIX = '/api';
const ADMIN_MFA_LOGIN_ATTEMPT_LIMIT = 5;
const ADMIN_MFA_LOGIN_WINDOW_MS = 15 * 60 * 1000;
const ADMIN_MFA_FRESHNESS_WINDOW_MS = 5 * 60 * 1000;
const EMAIL_ENUMERATION_ROUTES = new Set([
  '/auth/email-verification/request', '/auth/recovery/request',
]);
const EMAIL_REQUEST_RESPONSE_FLOOR_MS = 80;

function commonSecurityHeaders(res, req, env) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  res.setHeader('Cache-Control', 'no-store');
  if (env && isProduction(env) && req && requestProtocol(req, env) === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }
}

function json(res, status, body) {
  const bytes = Buffer.from(JSON.stringify(body));
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', String(bytes.length));
  res.writeHead(status);
  res.end(bytes);
}

async function jsonAfterMinimumDelay(res, status, body, startedAt) {
  const remaining = EMAIL_REQUEST_RESPONSE_FLOOR_MS - (performance.now() - startedAt);
  if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
  json(res, status, body);
}

const STATIC_MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'], ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'], ['.svg', 'image/svg+xml'], ['.png', 'image/png'], ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'], ['.webp', 'image/webp'], ['.gif', 'image/gif'], ['.ico', 'image/x-icon'],
  ['.woff', 'font/woff'], ['.woff2', 'font/woff2'], ['.ttf', 'font/ttf'], ['.otf', 'font/otf'],
  ['.json', 'application/json; charset=utf-8'], ['.txt', 'text/plain; charset=utf-8'],
]);
const PRIVATE_STATIC_EXTENSIONS = new Set([
  '.pem', '.key', '.p8', '.p12', '.pfx', '.crt', '.cer', '.der', '.jks', '.keystore',
  '.sqlite', '.sqlite3', '.db', '.wal', '.shm', '.aesgcm', '.gcm', '.enc', '.part', '.backup',
  '.conf', '.ini', '.yaml', '.yml', '.toml', '.properties', '.secret',
]);
const PRIVATE_STATIC_NAME_PART = /(?:^|[-_.])(?:env|credentials?|secrets?|private(?:[-_]?key)?|config|settings|database)(?:$|[-_.])/i;

function isPrivateStaticPath(requestedPath) {
  return requestedPath.split('/').filter(Boolean).some((segment) => {
    const normalized = segment.toLowerCase();
    return normalized.startsWith('.')
      || PRIVATE_STATIC_EXTENSIONS.has(path.extname(normalized))
      || PRIVATE_STATIC_NAME_PART.test(normalized);
  });
}

function staticSecurityHeaders(res, req, env) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  if (isProduction(env) && requestProtocol(req, env) === 'https') res.setHeader('Strict-Transport-Security', 'max-age=31536000');
}

function resolveStaticFile(root, requestedPath) {
  let candidate = path.resolve(root, `.${requestedPath}`);
  if (candidate !== root && !candidate.startsWith(`${root}${path.sep}`)) {
    const error = new Error('Static path escapes its root.');
    error.code = 'PATH_REJECTED';
    throw error;
  }
  let fileStat = statSync(candidate);
  if (fileStat.isDirectory()) {
    candidate = path.join(candidate, 'index.html');
    fileStat = statSync(candidate);
  }
  const resolvedRoot = realpathSync(root);
  const resolvedFile = realpathSync(candidate);
  if (!isPathWithin(resolvedRoot, resolvedFile)) {
    const error = new Error('Static symlink escapes its root.');
    error.code = 'PATH_REJECTED';
    throw error;
  }
  fileStat = statSync(resolvedFile);
  return { candidate: resolvedFile, fileStat, resolvedRoot };
}

function openStaticFileSafely(file, backupDirectory) {
  let backupRoot = null;
  if (backupDirectory) {
    backupRoot = resolvePathWithExistingAncestor(backupDirectory, 'TAKECASH_BACKUP_DIR').path;
    if (isPathWithin(backupRoot, file.candidate)) return { blocked: true };
  }

  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
  const descriptor = openSync(file.candidate, flags);
  try {
    const openedStat = fstatSync(descriptor);
    const currentRealPath = realpathSync(file.candidate);
    const currentStat = statSync(currentRealPath);
    if (!openedStat.isFile()
      || !isPathWithin(file.resolvedRoot, currentRealPath)
      || openedStat.dev !== file.fileStat.dev
      || openedStat.ino !== file.fileStat.ino
      || openedStat.dev !== currentStat.dev
      || openedStat.ino !== currentStat.ino) {
      const error = new Error('Static file changed while it was being resolved.');
      error.code = 'PATH_REJECTED';
      throw error;
    }
    if (backupRoot && isPathWithin(backupRoot, currentRealPath)) {
      closeSync(descriptor);
      return { blocked: true };
    }

    const header = Buffer.alloc(MAGIC_BACKUP_HEADER.length);
    const bytesRead = readSync(descriptor, header, 0, header.length, 0);
    if (bytesRead === header.length && header.equals(MAGIC_BACKUP_HEADER)) {
      closeSync(descriptor);
      return { blocked: true };
    }
    return { descriptor, blocked: false };
  } catch (error) {
    closeSync(descriptor);
    throw error;
  }
}

const MAGIC_BACKUP_HEADER = Buffer.from('TCBACK01', 'ascii');

async function serveStatic(req, res, pathname, staticRoot, env, backupDirectory = null) {
  staticSecurityHeaders(res, req, env);
  if (!['GET', 'HEAD'].includes(req.method ?? 'GET')) {
    res.setHeader('Allow', 'GET, HEAD');
    json(res, 405, { error: 'method_not_allowed' });
    return;
  }

  let decodedPath;
  try { decodedPath = decodeURIComponent(pathname); } catch {
    json(res, 400, { error: 'invalid_path' });
    return;
  }
  if (decodedPath.includes(String.fromCharCode(0)) || decodedPath.includes('\\')) {
    json(res, 400, { error: 'invalid_path' });
    return;
  }
  if (decodedPath.split('/').some((segment) => segment === '.' || segment === '..')) {
    json(res, 403, { error: 'path_rejected' });
    return;
  }
  // All dotfiles, secrets, key material, local databases and private config
  // names are intentionally unavailable over HTTP, including .env.example.
  if (isPrivateStaticPath(decodedPath)) {
    json(res, 404, { error: 'not_found' });
    return;
  }

  const root = path.resolve(staticRoot);
  let file;
  try {
    file = resolveStaticFile(root, decodedPath);
  } catch (error) {
    if (error?.code === 'PATH_REJECTED') {
      json(res, 403, { error: 'path_rejected' });
      return;
    }
    if (path.extname(decodedPath)) {
      json(res, error?.code === 'ENOENT' ? 404 : 500, { error: error?.code === 'ENOENT' ? 'not_found' : 'file_unavailable' });
      return;
    }
    try { file = resolveStaticFile(root, '/index.html'); } catch {
      json(res, 503, { error: 'static_build_unavailable' });
      return;
    }
  }
  const resolvedRelativePath = path.relative(root, file.candidate).split(path.sep).join('/');
  if (isPrivateStaticPath(resolvedRelativePath)) {
    json(res, 404, { error: 'not_found' });
    return;
  }
  if (!file.fileStat.isFile()) {
    json(res, 404, { error: 'not_found' });
    return;
  }

  let opened;
  try {
    opened = openStaticFileSafely(file, backupDirectory);
  } catch (error) {
    if (error?.code === 'PATH_REJECTED' || error?.code === 'ELOOP') {
      json(res, 403, { error: 'path_rejected' });
      return;
    }
    json(res, error?.code === 'ENOENT' ? 404 : 500, { error: error?.code === 'ENOENT' ? 'not_found' : 'file_unavailable' });
    return;
  }
  if (opened.blocked) {
    json(res, 404, { error: 'not_found' });
    return;
  }

  const extension = path.extname(file.candidate).toLowerCase();
  res.setHeader('Content-Type', STATIC_MIME_TYPES.get(extension) ?? 'application/octet-stream');
  res.setHeader('Content-Length', String(file.fileStat.size));
  res.setHeader('Cache-Control', extension === '.html' ? 'no-cache' : (decodedPath.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'));
  res.writeHead(200);
  if (req.method === 'HEAD') { closeSync(opened.descriptor); res.end(); return; }
  await pipeline(createReadStream(file.candidate, { fd: opened.descriptor, autoClose: true }), res);
}

function parseCookies(header = '') {
  const cookies = Object.create(null);
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 1) continue;
    const name = part.slice(0, index).trim();
    if (!/^[a-zA-Z0-9_-]+$/.test(name)) continue;
    try { cookies[name] = decodeURIComponent(part.slice(index + 1).trim()); } catch { /* Ignore malformed cookie. */ }
  }
  return cookies;
}

function isProduction(env) {
  return env.NODE_ENV === 'production';
}

function secureCookiesEnabled(env, req) {
  return isProduction(env) || env.TAKECASH_COOKIE_SECURE === 'true' || req.headers.origin?.startsWith('https://') === true;
}

function sessionCookieName(env) {
  return isProduction(env) ? '__Host-takecash_session' : 'takecash_session';
}

function adminChallengeCookieName(env) {
  return isProduction(env) ? '__Host-takecash_admin_challenge' : 'takecash_admin_challenge';
}

function cookie(name, value, maxAge, secure) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

function authCookie(token, maxAge, secure, env) {
  return cookie(sessionCookieName(env), token, maxAge, secure);
}

function adminChallengeCookie(token, maxAge, secure, env) {
  return cookie(adminChallengeCookieName(env), token, maxAge, secure);
}

function clearedCookie(name, secure) {
  return `${name}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}`;
}

function clearAuthCookies(secure, env) {
  return [
    clearedCookie(sessionCookieName(env), secure),
    clearedCookie('takecash_session', secure),
    clearedCookie('__Host-takecash_session', true),
    clearedCookie(adminChallengeCookieName(env), secure),
    clearedCookie('takecash_admin_challenge', secure),
    clearedCookie('__Host-takecash_admin_challenge', true),
  ];
}

function buildOriginAllowlist(env) {
  if (env.TAKECASH_ALLOWED_ORIGINS) {
    return new Set(env.TAKECASH_ALLOWED_ORIGINS.split(',').map((item) => item.trim()).filter(Boolean));
  }
  const defaults = new Set(['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173']);
  if (env.TAKECASH_PUBLIC_ORIGIN) defaults.add(env.TAKECASH_PUBLIC_ORIGIN);
  return defaults;
}

function requestHost(req, env) {
  const forwardedHost = env.TAKECASH_TRUST_PROXY === 'true' ? req.headers['x-forwarded-host'] : null;
  return (typeof forwardedHost === 'string' ? forwardedHost.split(',')[0]?.trim() : '') || req.headers.host || '';
}

function requestProtocol(req, env) {
  const forwardedProto = env.TAKECASH_TRUST_PROXY === 'true' ? req.headers['x-forwarded-proto'] : null;
  return (typeof forwardedProto === 'string' ? forwardedProto.split(',')[0]?.trim() : '') || (req.socket.encrypted ? 'https' : 'http');
}

function requireSameOrigin(req, allowedOrigins, env) {
  const origin = req.headers.origin;
  if (typeof origin !== 'string') return false;
  try {
    const originUrl = new URL(origin);
    if (!['http:', 'https:'].includes(originUrl.protocol) || originUrl.origin !== origin) return false;
    const fetchSite = req.headers['sec-fetch-site'];
    if (fetchSite && !['same-origin', 'none'].includes(fetchSite)) return false;

    const hostMatches = originUrl.host.toLowerCase() === requestHost(req, env).toLowerCase();
    const explicitlyAllowed = allowedOrigins.has(origin);
    // Reverse proxies may present an internal Host to the API; an exact operator
    // allowlist entry is then required instead of accepting arbitrary origins.
    if (!hostMatches && !explicitlyAllowed) return false;
    if (isProduction(env)) {
      return originUrl.protocol === 'https:' && requestProtocol(req, env) === 'https';
    }
    return true;
  } catch {
    return false;
  }
}

function parseRequestKey(req, secret, env) {
  let source = req.socket.remoteAddress ?? 'unknown';
  if (env.TAKECASH_TRUST_PROXY === 'true' && typeof req.headers['x-forwarded-for'] === 'string') {
    const forwardedClient = req.headers['x-forwarded-for'].split(',')[0]?.trim();
    if (forwardedClient && isIP(forwardedClient)) source = forwardedClient;
  }
  return createHmac('sha256', secret).update(source).digest('hex');
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    req.on('data', (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        const error = new Error('Request body too large.');
        error.status = 413;
        reject(error);
        return;
      }
      if (size === 0) { resolve({}); return; }
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('JSON object required.');
        resolve(value);
      } catch {
        const error = new Error('Invalid JSON request body.');
        error.status = 400;
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

function authorizeAdmin(database, session, { requestId, action, targetKind, targetId = null, reason }) {
  if (!session || session.user.role !== 'admin') return false;
  appendAudit(database, { actorUserId: session.user.id, action, targetKind, targetId, reason, requestId });
  return true;
}

function adminMfaFresh(database, session, now = Date.now()) {
  if (!session || session.user.role !== 'admin') return false;
  const row = database.prepare(`
    SELECT last_mfa_verified_at AS verifiedAt
    FROM auth_sessions WHERE id = ? AND user_id = ? AND revoked_at IS NULL
  `).get(session.sessionId, session.user.id);
  if (typeof row?.verifiedAt !== 'string' || row.verifiedAt.length === 0 || !Number.isFinite(now)) return false;
  const verifiedAt = Date.parse(row.verifiedAt);
  if (!Number.isFinite(verifiedAt)) return false;
  const age = now - verifiedAt;
  return age >= 0 && age <= ADMIN_MFA_FRESHNESS_WINDOW_MS;
}

function recordSuccessfulLogin(database, { userId, sourceHash, userAgentHash, requestId, now }) {
  const previous = database.prepare(`
    SELECT source_hash AS sourceHash FROM security_events
    WHERE actor_user_id = ? AND event_type = 'auth.login_success' AND source_hash IS NOT NULL
    ORDER BY created_at DESC, id DESC LIMIT 1
  `).get(userId);
  const newSource = !previous || previous.sourceHash !== sourceHash;
  if (newSource) {
    appendSecurityEvent(database, {
      actorUserId: userId, eventType: 'auth.login_new_source', severity: 'warning',
      sourceHash, userAgentHash, requestId, now,
    });
  }
  appendSecurityEvent(database, {
    actorUserId: userId, eventType: 'auth.login_success', severity: 'info',
    sourceHash, userAgentHash, requestId, now,
  });
  return newSource;
}

// Late delivery callbacks retain only token digests, never the bearer values.
function accountTokenDeliveryFailureHandler({
  database, userId, purpose, tokenHash, now, sourceHash, userAgentHash, requestId,
}) {
  return () => {
    revokeAccountSecurityTokenByHash(database, { userId, purpose, tokenHash, now: now() });
    appendSecurityEvent(database, {
      actorUserId: userId, eventType: `auth.${purpose}_delivery_failed`,
      severity: 'warning', sourceHash, userAgentHash, requestId, now: now(),
    });
  };
}

function emailChangeTokenDeliveryFailureHandler({
  database, userId, tokenHash, now, sourceHash, userAgentHash, requestId,
}) {
  return () => {
    revokeEmailChangeTokenByHash(database, { userId, tokenHash, now: now() });
    appendSecurityEvent(database, {
      actorUserId: userId, eventType: 'auth.email_change_delivery_failed',
      severity: 'warning', sourceHash, userAgentHash, requestId, now: now(),
    });
  };
}

function rejectUnknownKeys(body, allowedKeys) {
  const allowed = new Set(allowedKeys);
  if (Object.keys(body).some((key) => !allowed.has(key))) {
    const error = new Error('La requête contient un champ inattendu.');
    error.code = 'INVALID_INPUT';
    throw error;
  }
}

function mapServiceError(error) {
  const map = {
    CONTEST_EXISTS: [409, 'contest_exists'],
    CONTEST_NOT_CORRECTABLE: [409, 'contest_not_correctable'],
    FINALIZATION_NOT_REVIEWABLE: [409, 'finalization_not_reviewable'],
    FINALIZATION_NOT_DUE: [409, 'finalization_not_due'],
    FINALIZATION_HAS_OPEN_DISPUTES: [409, 'finalization_has_open_disputes'],
    FINALIZATION_INSUFFICIENT_PARTICIPANTS: [409, 'finalization_insufficient_participants'],
    FINALIZATION_SNAPSHOT_MISSING: [409, 'finalization_snapshot_missing'],
    FINALIZATION_SNAPSHOT_INCOMPLETE: [409, 'finalization_snapshot_incomplete'],
    FINALIZATION_ALREADY_APPROVED: [409, 'finalization_already_approved'],
    FINALIZATION_REVIEWER_HANDLED_DISPUTE: [403, 'finalization_reviewer_handled_dispute'],
    ADMIN_REQUIRED: [403, 'admin_required'],
    EVENT_NOT_FOUND: [404, 'event_not_found'],
    EVENT_ALREADY_CORRECTED: [409, 'event_already_corrected'],
    INVALID_ADJUSTMENT: [409, 'invalid_adjustment'],
    INVALID_REASON: [400, 'invalid_reason'],
    INVALID_DISPUTE: [400, 'invalid_dispute'],
    DISPUTE_WINDOW_CLOSED: [409, 'dispute_window_closed'],
    SCRYPT_QUEUE_FULL: [503, 'authentication_busy'],
    NO_CONTEST_ACTIVITY: [403, 'no_contest_activity'],
    DISPUTE_NOT_OPEN: [409, 'dispute_not_open'],
    INVALID_INPUT: [400, 'invalid_input'],
    CONTEST_NOT_FOUND: [404, 'contest_not_found'],
    RECONCILIATION_NOT_FOUND: [404, 'reconciliation_not_found'],
    EVIDENCE_NOT_FOUND: [404, 'evidence_not_found'],
    EVIDENCE_REVISION_CHANGED: [409, 'evidence_revision_changed'],
    PROVIDER_NOT_APPROVED: [409, 'provider_not_approved'],
    INVALID_RECONCILIATION_AMOUNT: [400, 'invalid_reconciliation_amount'],
    INVALID_RECONCILIATION_REFERENCE: [400, 'invalid_reconciliation_reference'],
    INVALID_IDEMPOTENCY_KEY: [400, 'invalid_idempotency_key'],
    MISSING_FINANCIAL_EVIDENCE: [400, 'missing_financial_evidence'],
    INVALID_RECONCILIATION_DECISION: [400, 'invalid_reconciliation_decision'],
    INDEPENDENT_REVIEW_REQUIRED: [403, 'independent_review_required'],
    RECONCILIATION_ALREADY_REVIEWED: [409, 'reconciliation_already_reviewed'],
    RECONCILIATION_ALREADY_APPROVED: [409, 'reconciliation_already_approved'],
    RECONCILIATION_DUPLICATE_REFERENCE: [409, 'reconciliation_duplicate_reference'],
    IDEMPOTENCY_CONFLICT: [409, 'idempotency_conflict'],
    CYCLE_NOT_FINALIZED: [409, 'cycle_not_finalized'],
    NO_REWARDS_TO_FUND: [409, 'no_rewards_to_fund'],
    INSUFFICIENT_VERIFIED_FUNDS: [409, 'insufficient_verified_funds'],
    PAYMENTS_DISABLED: [409, 'payments_disabled'],
    PAYOUT_STATE_INVALID: [409, 'payout_state_invalid'],
    FUNDING_INVARIANT_BROKEN: [409, 'funding_invariant_broken'],
    REWARDS_ALREADY_FUNDED: [409, 'rewards_already_funded'],
    INVALID_REVERSAL_SOURCE: [400, 'invalid_reversal_source'],
    INVALID_REVERSAL_TYPE: [400, 'invalid_reversal_type'],
    INVALID_REVERSAL_AMOUNT: [400, 'invalid_reversal_amount'],
    INVALID_REVERSAL_REFERENCE: [400, 'invalid_reversal_reference'],
    RECEIPT_NOT_APPROVED: [409, 'receipt_not_approved'],
    REVERSAL_EXCEEDS_SOURCE: [409, 'reversal_exceeds_source'],
    REVERSAL_DUPLICATE_REFERENCE: [409, 'reversal_duplicate_reference'],
    REVERSAL_NOT_FOUND: [404, 'reversal_not_found'],
    REVERSAL_ALREADY_REVIEWED: [409, 'reversal_already_reviewed'],
    INVALID_PRIVACY_REQUEST: [400, 'invalid_privacy_request'],
    PRIVACY_ACCOUNT_NOT_FOUND: [404, 'privacy_account_not_found'],
    PRIVACY_REQUEST_NOT_ELIGIBLE: [403, 'privacy_request_not_eligible'],
    DELETION_REQUEST_NOT_FOUND: [404, 'deletion_request_not_found'],
    DELETION_REQUEST_INVALID_STATE: [409, 'deletion_request_invalid_state'],
    INVALID_PRIVACY_DECISION: [400, 'invalid_privacy_decision'],
    PRIVACY_INDEPENDENT_REVIEW_REQUIRED: [403, 'privacy_independent_review_required'],
    DATA_ERASURE_ACK_REQUIRED: [400, 'data_erasure_ack_required'],
  };
  return map[error?.code] ?? [400, 'invalid_request'];
}

export function createApiServer({
  database,
  env = process.env,
  now = Date.now,
  sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  staticDirectory = null,
  backupDirectory = null,
  securityEmailAdapter = null,
  securityEmailLogger = console,
  securityEmailMaxQueueSize = 100,
  securityEmailMaxOutstandingSends = 4,
  privateDemoAccess: configuredPrivateDemoAccess = undefined,
}) {
  const privateDemoAccess = configuredPrivateDemoAccess === undefined
    ? createPrivateDemoAccess(env)
    : configuredPrivateDemoAccess;
  if (env.TAKECASH_SYNTHETIC_PREVIEW === 'true' && !privateDemoAccess) {
    throw new Error('Synthetic leaderboard fixtures require the private-demo access gate.');
  }
  const allowedOrigins = buildOriginAllowlist(env);
  const rateLimitSecret = env.TAKECASH_RATE_LIMIT_SECRET || randomBytes(32).toString('hex');
  const emailExpiration = readEmailExpirationConfig(env);
  const securityEmailService = createSecurityEmailService({
    adapter: securityEmailAdapter,
    database,
    rateLimitSecret,
    logger: securityEmailLogger,
    now,
    sendTimeoutMs: parseEmailSendTimeoutMs(env.TAKECASH_EMAIL_SEND_TIMEOUT_MS),
    maxQueueSize: securityEmailMaxQueueSize,
    maxOutstandingSends: securityEmailMaxOutstandingSends,
  });
  const rateLimit = (scope, keyHash, limit, windowMs) => consumePersistentRateLimit(database, scope, keyHash, {
    limit, windowMs, now: now(),
  });
  const queueSecurityTokenEmail = (req, {
    user,
    recipient = user.email,
    purpose,
    token,
    expiresAt,
    requestId,
    onFailure,
  }) => {
    if (!securityEmailService.configured) return { status: 'unconfigured' };
    const origin = env.TAKECASH_PUBLIC_ORIGIN || req.headers.origin;
    if (typeof origin !== 'string') return { status: 'invalid_origin' };
    let parsedOrigin;
    try { parsedOrigin = new URL(origin); } catch { return { status: 'invalid_origin' }; }
    if (parsedOrigin.origin !== origin || !['http:', 'https:'].includes(parsedOrigin.protocol)) return { status: 'invalid_origin' };
    if (!allowedOrigins.has(origin) && parsedOrigin.host.toLowerCase() !== requestHost(req, env).toLowerCase()) return { status: 'invalid_origin' };
    const page = purpose === 'email_change' ? '/compte/changer-email'
      : purpose === 'password_recovery' ? '/compte/recuperation' : '/compte/verifier-email';
    const link = new URL(page, origin);
    // Keep bearer tokens in the fragment so browsers and reverse proxies never
    // send them in the initial HTTP request target or Referer header.
    link.hash = new URLSearchParams({ token }).toString();
    const locale = String(req.headers['accept-language'] ?? '').trim().toLowerCase().startsWith('en') ? 'en' : 'fr';
    return securityEmailService.enqueue({
      templateKey: purpose === 'password_recovery' ? 'password_reset' : 'email_verification',
      recipient,
      actionUrl: link.toString(),
      expiresAt,
      displayName: user.pseudonym ?? '',
      locale,
      requestId,
      onFailure,
    });
  };
  const queueSecurityNotification = ({ recipient, templateKey, requestId, locale = 'fr', detail = '' }) =>
    securityEmailService.enqueue({ recipient, templateKey, requestId, locale, detail });

  const handleRequest = async (req, res) => {
    const requestStartedAt = performance.now();
    commonSecurityHeaders(res, req, env);
    const requestId = randomUUID();
    res.setHeader('X-Request-Id', requestId);

    const requestUrl = parseUrl(req.url ?? '/', true);
    const pathname = requestUrl.pathname ?? '/';
    if (privateDemoAccess && isProduction(env) && requestProtocol(req, env) !== 'https') {
      const body = Buffer.from('HTTPS requis.');
      res.writeHead(426, {
        Upgrade: 'TLS/1.2',
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': String(body.length),
        'Cache-Control': 'no-store',
      });
      res.end(body);
      return;
    }
    if (privateDemoAccess && !isPrivateDemoAuthorized(req.headers.authorization, privateDemoAccess)) {
      challengePrivateDemoAccess(res);
      return;
    }
    if (pathname === '/api/health' && req.method === 'GET') {
      try {
        database.prepare('SELECT 1').get();
        json(res, 200, { status: 'ok' });
      } catch {
        json(res, 503, { status: 'unavailable' });
      }
      return;
    }
    if (!pathname.startsWith(API_PREFIX)) {
      if (staticDirectory) {
        await serveStatic(req, res, pathname, staticDirectory, env, backupDirectory);
        return;
      }
      json(res, 404, { error: 'not_found' });
      return;
    }

    const route = pathname.slice(API_PREFIX.length) || '/';
    const allowedMethods = {
      '/auth/register': ['POST'],
      '/auth/login': ['POST'],
      '/auth/logout': ['POST'],
      '/auth/me': ['GET'],
      '/auth/profile': ['PATCH'],
      '/auth/sessions': ['GET'],
      '/auth/sessions/revoke-others': ['POST'],
      '/auth/registration/challenge': ['POST'],
      '/auth/mfa/challenge': ['GET'],
      '/auth/mfa/status': ['GET'],
      '/auth/mfa/enroll': ['POST'],
      '/auth/mfa/confirm': ['POST'],
      '/auth/mfa/verify': ['POST'],
      '/auth/mfa/step-up': ['POST'],
      '/auth/email-verification/request': ['POST'],
      '/auth/verify-email': ['POST'],
      '/auth/email-change/request': ['POST'],
      '/auth/verify-email-change': ['POST'],
      '/auth/recovery/request': ['POST'],
      '/auth/recovery/complete': ['POST'],
      '/privacy/data-export': ['GET'],
      '/privacy/deletion-requests': ['GET', 'POST'],
      '/privacy/deletion-requests/withdraw': ['POST'],
      '/leaderboard/current': ['GET'],
      '/leaderboard/history': ['GET'],
      '/leaderboard/public': ['GET'],
      '/video/history': ['GET'],
      '/leaderboard/disputes': ['POST'],
      '/admin/contests/approve-finalization': ['POST'],
      '/admin/overview': ['GET'],
      '/admin/users': ['GET'],
      '/admin/security/events': ['GET'],
      '/admin/privacy/deletion-requests': ['GET'],
      '/admin/privacy/deletion-requests/review': ['POST'],
      '/admin/privacy/deletion-requests/complete': ['POST'],
      '/admin/financial/overview': ['GET'],
      '/admin/financial/reconciliations': ['POST'],
      '/admin/financial/reconciliations/evidence': ['POST'],
      '/admin/financial/reconciliations/review': ['POST'],
      '/admin/financial/funding-pool/reconciliations': ['POST'],
      '/admin/financial/funding-pool/reconciliations/evidence': ['POST'],
      '/admin/financial/funding-pool/reconciliations/review': ['POST'],
      '/admin/financial/reversals': ['POST'],
      '/admin/financial/reversals/review': ['POST'],
      '/admin/financial/rewards/fund': ['POST'],
      '/admin/events': ['GET'],
      '/admin/contests/start': ['POST'],
      '/admin/contests/finalize-due': ['POST'],
      '/admin/contests/correct-event': ['POST'],
      '/admin/disputes/resolve': ['POST'],
      '/admin/audit': ['GET'],
    };
    const methods = allowedMethods[route];
    const isOptions = req.method === 'OPTIONS';
    if (!methods || (!methods.includes(req.method) && !isOptions)) {
      if (methods) res.setHeader('Allow', [...methods, 'OPTIONS'].join(', '));
      json(res, methods ? 405 : 404, { error: methods ? 'method_not_allowed' : 'not_found' });
      return;
    }

    const stateChanging = !['GET', 'HEAD', 'OPTIONS'].includes(req.method ?? 'GET');
    if ((stateChanging || isOptions) && !requireSameOrigin(req, allowedOrigins, env)) {
      json(res, 403, { error: 'origin_rejected', message: 'Origine non autorisée.' });
      return;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (route === '/auth/register' && (isProduction(env) || env.TAKECASH_ENABLE_MEMBER_REGISTRATION !== 'true')) {
      json(res, 403, { error: 'registration_disabled', message: 'Les inscriptions sont désactivées par défaut. En développement local seulement, activez explicitement TAKECASH_ENABLE_MEMBER_REGISTRATION=true; la production reste bloquée tant que les contrôles de lancement ne sont pas activés.' });
      return;
    }
    if (route === '/auth/register' && !securityEmailService.configured) {
      json(res, 503, { error: 'email_delivery_unconfigured', message: 'La création de compte est suspendue tant qu’un adaptateur de courrier de sécurité n’est pas configuré.' });
      return;
    }

    const sourceHash = parseRequestKey(req, rateLimitSecret, env);
    const userAgentValue = String(req.headers['user-agent'] ?? '').slice(0, 512);
    const userAgentHash = keyedFingerprint(rateLimitSecret, 'user-agent', userAgentValue);
    const cookies = parseCookies(req.headers.cookie);
    const session = getSession(database, cookies[sessionCookieName(env)], {
      userAgentHash, sourceHash, requestId, now: now(),
    });
    const adminChallengeToken = cookies[adminChallengeCookieName(env)];
    if (route.startsWith('/admin/') && (!session || session.user.role !== 'admin')) {
      const accessLimit = rateLimit('admin-denied-source', sourceHash, 20, 15 * 60 * 1000);
      if (!accessLimit.allowed) {
        res.setHeader('Retry-After', String(accessLimit.retryAfterSeconds));
        json(res, 429, { error: 'rate_limited', message: 'Trop de demandes vers la console admin.' });
        return;
      }
      appendSecurityEvent(database, {
        actorUserId: session?.user.id ?? null, eventType: 'admin.authorization_denied',
        severity: 'warning', sourceHash, userAgentHash, requestId, now: now(),
      });
      json(res, 403, { error: 'admin_required', message: 'Une session administrateur est requise.' });
      return;
    }
    if ((route === '/leaderboard/current' || route === '/leaderboard/history' || route === '/video/history') && !session) {
      json(res, 401, { error: 'authentication_required' });
      return;
    }

    if (route === '/auth/me') {
      json(res, 200, { user: session?.user ?? null });
      return;
    }
    if (route === '/privacy/data-export') {
      if (!session) { json(res, 401, { error: 'authentication_required' }); return; }
      const exportKey = keyedFingerprint(rateLimitSecret, 'privacy-data-export-user', session.user.id);
      const rate = rateLimit('privacy-data-export', exportKey, 5, 60 * 60 * 1000);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        json(res, 429, { error: 'rate_limited', message: 'Trop d’exports pour ce compte. Réessaie plus tard.' });
        return;
      }
      const exportData = exportOwnAccountData(database, session.user.id, now());
      res.setHeader('Content-Disposition', `attachment; filename="takecash-account-export-${new Date(now()).toISOString().slice(0, 10)}.json"`);
      json(res, 200, exportData);
      return;
    }
    if (route === '/privacy/deletion-requests') {
      if (!session) { json(res, 401, { error: 'authentication_required' }); return; }
      if (req.method === 'GET') {
        json(res, 200, getOwnDeletionRequests(database, session.user.id));
        return;
      }
    }
    if (route === '/admin/privacy/deletion-requests') {
      json(res, 200, getAdminDeletionRequests(database, Number(requestUrl.query.limit) || 100));
      return;
    }
    if (route === '/auth/sessions') {
      if (!session) { json(res, 401, { error: 'authentication_required' }); return; }
      const rows = database.prepare(`
        SELECT id, created_at AS createdAt, last_seen_at AS lastSeenAt,
          expires_at AS expiresAt
        FROM auth_sessions
        WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
        ORDER BY last_seen_at DESC, created_at DESC LIMIT 20
      `).all(session.user.id, new Date(now()).toISOString());
      json(res, 200, {
        sessions: rows.map((row) => ({ ...row, current: row.id === session.sessionId })),
      });
      return;
    }
    if (route === '/auth/mfa/challenge') {
      const pending = adminChallengeToken
        ? findAdminMfaChallenge(database, adminChallengeToken, 'admin_mfa_login', now())
          ?? findAdminMfaChallenge(database, adminChallengeToken, 'admin_mfa_enroll', now())
        : null;
      json(res, 200, {
        challengeType: pending?.challengeType ?? null,
        expiresAt: pending?.expiresAt ?? null,
      });
      return;
    }
    if (route === '/auth/mfa/status') {
      if (!session) { json(res, 401, { error: 'authentication_required' }); return; }
      if (session.user.role !== 'admin') {
        json(res, 403, { error: 'admin_required', message: 'Une session administrateur est requise.' });
        return;
      }
      json(res, 200, {
        enabled: adminMfaEnabled(database, session.user.id),
        availableRecoveryCodes: database.prepare(`
          SELECT COUNT(*) AS count FROM admin_mfa_recovery_codes
          WHERE user_id = ? AND used_at IS NULL
        `).get(session.user.id).count,
        stepUpRequired: !adminMfaFresh(database, session, now()),
      });
      return;
    }
    const preAuthenticationMfaRoutes = new Set(['/auth/mfa/challenge', '/auth/mfa/enroll', '/auth/mfa/confirm', '/auth/mfa/verify']);
    if (route.startsWith('/auth/mfa/') && !preAuthenticationMfaRoutes.has(route)
      && session?.user.role !== 'admin') {
      json(res, 403, { error: 'admin_required', message: 'Une session administrateur est requise.' });
      return;
    }
    if (route.startsWith('/admin/') && stateChanging && session?.user.role === 'admin'
      && !adminMfaFresh(database, session, now())) {
      appendSecurityEvent(database, {
        actorUserId: session.user.id, eventType: 'admin.step_up_required',
        severity: 'warning', sourceHash, userAgentHash, requestId, now: now(),
      });
      json(res, 403, {
        error: 'admin_mfa_step_up_required',
        message: 'Confirme un nouveau code d’authentification multifacteur pour continuer.',
      });
      return;
    }
    if (route === '/leaderboard/public') {
      json(res, 200, env.TAKECASH_SYNTHETIC_PREVIEW === 'true'
        ? getSyntheticPreviewLeaderboard(now())
        : getPublicLeaderboard(database));
      return;
    }
    if (route === '/leaderboard/current') {
      json(res, 200, getCurrentLeaderboard(database, session.user.id));
      return;
    }
    if (route === '/leaderboard/history') {
      json(res, 200, { history: getLeaderboardHistory(database, session.user.id) });
      return;
    }
    if (route === '/video/history') {
      json(res, 200, getMemberVideoHistory(database, session.user.id, Number(requestUrl.query.limit) || 100));
      return;
    }
    if (route === '/admin/overview') {
      json(res, 200, getAdminLeaderboardOverview(database, now(), session.user.id));
      return;
    }
    if (route === '/admin/users') {
      json(res, 200, getAdminUsers(database, {
        limit: Number(requestUrl.query.limit),
        offset: Number(requestUrl.query.offset),
      }));
      return;
    }
    if (route === '/admin/security/events') {
      json(res, 200, { events: latestSecurityEvents(database, Number(requestUrl.query.limit) || 100) });
      return;
    }
    if (route === '/admin/financial/overview') {
      json(res, 200, getAdminFinancialOverview(database));
      return;
    }
    if (route === '/admin/events') {
      json(res, 200, { events: getAdminRecentEvents(database, Number(requestUrl.query.limit) || 100) });
      return;
    }
    if (route === '/admin/audit') {
      json(res, 200, { entries: latestAuditEntries(database, Number(requestUrl.query.limit) || 50) });
      return;
    }

    if (route === '/auth/registration/challenge') {
      if (isProduction(env) || env.TAKECASH_ENABLE_MEMBER_REGISTRATION !== 'true' || !securityEmailService.configured) {
        json(res, 403, { error: 'registration_disabled' });
        return;
      }
      const source = parseRequestKey(req, rateLimitSecret, env);
      const fingerprint = keyedFingerprint(rateLimitSecret, 'registration-source', source);
      const rate = rateLimit('register-challenge', fingerprint, 5, 60 * 60 * 1000);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        json(res, 429, { error: 'rate_limited' });
        return;
      }
      const rawToken = randomBytes(32).toString('base64url');
      const timestamp = new Date(now()).toISOString();
      const expiresAt = new Date(now() + 10 * 60 * 1000).toISOString();
      database.prepare(`
        DELETE FROM registration_challenges
        WHERE expires_at <= ? OR (consumed_at IS NOT NULL AND consumed_at <= ?)
      `).run(timestamp, new Date(now() - 24 * 60 * 60 * 1000).toISOString());
      database.prepare(`
        INSERT INTO registration_challenges (id, token_hash, source_hash, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(
        randomUUID(), createHash('sha256').update(`takecash-registration-v1:${rawToken}`, 'utf8').digest('hex'),
        source, timestamp, expiresAt,
      );
      json(res, 200, { challenge: rawToken, minimumDwellMs: 1500, expiresAt });
      return;
    }

    if (req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      json(res, 415, { error: 'json_required' });
      return;
    }
    let body;
    try {
      body = await readBody(req);
    } catch (error) {
      json(res, error.status ?? 400, { error: error.status === 413 ? 'body_too_large' : 'invalid_json' });
      return;
    }

    const normalizedIdentity = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const identityHash = keyedFingerprint(rateLimitSecret, 'login-identity', normalizedIdentity || 'invalid-email');
    const emailSecurityRoutes = new Set([
      '/auth/login', '/auth/register', '/auth/email-verification/request',
      '/auth/recovery/request', '/auth/verify-email', '/auth/recovery/complete',
      '/auth/email-change/request', '/auth/verify-email-change',
    ]);
    const sourceLimit = route === '/auth/register' ? 5 : route === '/auth/login' ? 20 : 30;
    const sourceWindow = route === '/auth/register' ? 60 * 60 * 1000 : 15 * 60 * 1000;
    const sourceScope = route === '/auth/register' ? 'register-source' : 'auth-source';
    const attemptScope = route === '/auth/register' ? 'register-identity'
      : route.includes('email-verification') || route === '/auth/verify-email' ? 'email-identity' : 'recovery-identity';
    const sourceDecision = emailSecurityRoutes.has(route)
      ? rateLimit(sourceScope, sourceHash, sourceLimit, sourceWindow)
      : { allowed: true, remaining: 0, retryAfterSeconds: 0 };
    // Login attempts are limited by source, not by the submitted email. A
    // third party must not be able to deny service to one account by guessing
    // its address; only registration and recovery-related flows use identity
    // counters here.
    const identityLimitedRoutes = ['/auth/register', '/auth/email-verification/request', '/auth/recovery/request'];
    const identityDecision = identityLimitedRoutes.includes(route)
      ? rateLimit(attemptScope, identityHash, 3,
        route === '/auth/register' ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000)
      : { allowed: true, remaining: 0, retryAfterSeconds: 0 };
    if (!sourceDecision.allowed || !identityDecision.allowed) {
      const retry = Math.max(sourceDecision.retryAfterSeconds, identityDecision.retryAfterSeconds);
      res.setHeader('Retry-After', String(retry));
      const response = { error: 'rate_limited', message: 'Veuillez réessayer plus tard.' };
      if (EMAIL_ENUMERATION_ROUTES.has(route)) {
        await jsonAfterMinimumDelay(res, 429, response, requestStartedAt);
      } else {
        json(res, 429, response);
      }
      return;
    }

    try {
      if (route === '/auth/profile') {
        if (!session) { json(res, 401, { error: 'authentication_required' }); return; }
        rejectUnknownKeys(body, ['pseudonym']);
        if (!Object.hasOwn(body, 'pseudonym') || (body.pseudonym !== null
          && (typeof body.pseudonym !== 'string' || body.pseudonym.trim().length < 1 || body.pseudonym.trim().length > 40))) {
          throw new AuthError('Le pseudo doit contenir de 1 à 40 caractères ou être vide.', 400, 'invalid_pseudonym');
        }
        const pseudonym = typeof body.pseudonym === 'string' ? body.pseudonym.trim() : null;
        const timestamp = new Date(now()).toISOString();
        database.transaction(() => {
          database.prepare('UPDATE users SET pseudonym = ?, updated_at = ? WHERE id = ?')
            .run(pseudonym, timestamp, session.user.id);
          appendAudit(database, {
            actorUserId: session.user.id, action: 'auth.profile_updated',
            targetKind: 'user', targetId: session.user.id,
            reason: 'Pseudo de compte mis à jour par la session propriétaire.', requestId,
          });
          appendSecurityEvent(database, {
            actorUserId: session.user.id, eventType: 'auth.profile_updated',
            severity: 'info', sourceHash, userAgentHash, requestId, now: now(),
          });
        }).immediate();
        json(res, 200, { user: { ...session.user, pseudonym } });
        return;
      }
      if (route === '/auth/sessions/revoke-others') {
        if (!session) { json(res, 401, { error: 'authentication_required' }); return; }
        if (session.user.role === 'admin' && !adminMfaFresh(database, session, now())) {
          json(res, 403, { error: 'admin_mfa_step_up_required', message: 'Confirme un nouveau code multifacteur avant de gérer les sessions.' });
          return;
        }
        rejectUnknownKeys(body, []);
        const timestamp = new Date(now()).toISOString();
        const changes = database.prepare(`
          UPDATE auth_sessions SET revoked_at = ?
          WHERE user_id = ? AND id <> ? AND revoked_at IS NULL
        `).run(timestamp, session.user.id, session.sessionId).changes;
        appendAudit(database, {
          actorUserId: session.user.id, action: 'auth.other_sessions_revoked',
          targetKind: 'user', targetId: session.user.id,
          reason: 'Sessions du compte révoquées à la demande du titulaire.', requestId,
        });
        appendSecurityEvent(database, {
          actorUserId: session.user.id, eventType: 'auth.other_sessions_revoked',
          severity: 'warning', sourceHash, userAgentHash, requestId, now: now(),
        });
        json(res, 200, { revokedCount: changes });
        return;
      }
      if (route === '/auth/mfa/step-up') {
        if (!session || session.user.role !== 'admin') { json(res, 403, { error: 'admin_required' }); return; }
        rejectUnknownKeys(body, ['code', 'recoveryCode']);
        const stepUpKey = keyedFingerprint(rateLimitSecret, 'admin-step-up', session.user.id);
        const decision = rateLimit('admin-mfa-step-up', stepUpKey, 5, 15 * 60 * 1000);
        if (!decision.allowed) {
          res.setHeader('Retry-After', String(decision.retryAfterSeconds));
          json(res, 429, { error: 'rate_limited', message: 'Trop de vérifications. Réessaie plus tard.' });
          return;
        }
        const mfaKey = decodeMfaEncryptionKey(env.TAKECASH_MFA_ENCRYPTION_KEY);
        const verified = verifyAdminMfa(database, session.user.id, body, mfaKey, now());
        if (!verified) {
          appendSecurityEvent(database, {
            actorUserId: session.user.id, eventType: 'auth.admin_step_up_failed',
            severity: 'warning', sourceHash, userAgentHash, requestId, now: now(),
          });
          json(res, 401, { error: 'admin_mfa_code_invalid', message: 'Code invalide ou déjà utilisé.' });
          return;
        }
        const timestamp = new Date(now()).toISOString();
        const updated = database.prepare(`
          UPDATE auth_sessions SET last_mfa_verified_at = ?, last_seen_at = ?
          WHERE id = ? AND user_id = ? AND revoked_at IS NULL
        `).run(timestamp, timestamp, session.sessionId, session.user.id).changes;
        if (updated !== 1) { json(res, 401, { error: 'authentication_required' }); return; }
        appendSecurityEvent(database, {
          actorUserId: session.user.id,
          eventType: verified.method === 'recovery_code' ? 'auth.admin_step_up_recovery_code' : 'auth.admin_step_up_verified',
          severity: verified.method === 'recovery_code' ? 'critical' : 'info', sourceHash, userAgentHash, requestId, now: now(),
        });
        json(res, 200, { ok: true, stepUpExpiresAt: new Date(now() + 5 * 60 * 1000).toISOString() });
        return;
      }
      if (route === '/auth/register') {
        rejectUnknownKeys(body, ['email', 'password', 'pseudonym', 'challenge', 'companyWebsite']);
        const rawChallenge = typeof body.challenge === 'string' ? body.challenge : '';
        const challengeHash = createHash('sha256').update(`takecash-registration-v1:${rawChallenge}`, 'utf8').digest('hex');
        const challenge = rawChallenge ? database.prepare(`
          SELECT id, source_hash AS sourceHash, created_at AS createdAt
          FROM registration_challenges
          WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ?
        `).get(challengeHash, new Date(now()).toISOString()) : null;
        const createdAtMs = challenge ? Date.parse(challenge.createdAt) : Number.NaN;
        const honeypot = typeof body.companyWebsite === 'string' && body.companyWebsite.trim().length > 0;
        if (!challenge || challenge.sourceHash !== sourceHash || !Number.isFinite(createdAtMs)
          || now() - createdAtMs < 1500 || now() - createdAtMs > 10 * 60 * 1000 || honeypot) {
          appendSecurityEvent(database, {
            eventType: honeypot ? 'auth.registration_honeypot' : 'auth.registration_challenge_rejected',
            severity: 'warning', sourceHash, userAgentHash, requestId, now: now(),
          });
          json(res, 400, { error: 'registration_challenge_invalid', message: 'Le formulaire a expiré ou n’a pas pu être validé. Recharge la page et réessaie.' });
          return;
        }
        const consumed = database.prepare(`
          UPDATE registration_challenges SET consumed_at = ?
          WHERE id = ? AND consumed_at IS NULL AND expires_at > ?
        `).run(new Date(now()).toISOString(), challenge.id, new Date(now()).toISOString()).changes;
        if (consumed !== 1) {
          json(res, 400, { error: 'registration_challenge_invalid', message: 'Le formulaire a déjà été utilisé. Recharge la page et réessaie.' });
          return;
        }
        const user = await registerMember(database, { ...body, requestId });
        const issued = issueAccountSecurityToken(database, {
          userId: user.id,
          purpose: 'email_verification',
          now: now(),
          ttlMs: emailExpiration.verificationTtlMs,
        });
        const queued = queueSecurityTokenEmail(req, {
          user,
          purpose: 'email_verification',
          token: issued.token,
          expiresAt: issued.expiresAt,
          requestId,
          onFailure: accountTokenDeliveryFailureHandler({
            database, userId: user.id, purpose: 'email_verification',
            tokenHash: hashAccountSecurityToken('email_verification', issued.token),
            now, sourceHash, userAgentHash, requestId,
          }),
        });
        if (queued.status !== 'queued') {
          revokeAccountSecurityToken(database, {
            userId: user.id, purpose: 'email_verification', token: issued.token, now: now(),
          });
          appendSecurityEvent(database, {
            actorUserId: user.id, eventType: 'auth.email_verification_delivery_unavailable',
            severity: 'warning', sourceHash, userAgentHash, requestId, now: now(),
          });
          json(res, 503, {
            error: 'email_delivery_unavailable',
            message: 'Le compte a été créé, mais aucun e-mail de confirmation n’a été mis en file. La connexion reste bloquée; réessaie lorsque l’envoi sera disponible.',
          });
          return;
        }
        appendSecurityEvent(database, {
          actorUserId: user.id, eventType: 'auth.registration_created',
          severity: 'info', sourceHash, userAgentHash, requestId, now: now(),
        });
        json(res, 201, {
          message: 'Compte créé. TAKECASH va tenter de transmettre un lien de confirmation; la livraison n’est pas garantie.',
        });
        return;
      }
      if (route === '/auth/login') {
        rejectUnknownKeys(body, ['email', 'password', 'code', 'recoveryCode']);
        const user = await verifyLoginCredentials(database, body);
        clearPersistentLoginFailures(database, sourceHash);
        const timestamp = new Date(now()).toISOString();
        appendSecurityEvent(database, {
          actorUserId: user.id, eventType: 'auth.login_credentials_valid',
          severity: 'info', sourceHash, userAgentHash, requestId, now: now(),
        });
        if (user.role === 'admin' && adminMfaEnabled(database, user.id)) {
          const challenge = createAdminMfaChallenge(database, user.id, 'admin_mfa_login', now());
          appendSecurityEvent(database, {
            actorUserId: user.id, eventType: 'auth.admin_mfa_challenge_issued',
            severity: 'info', sourceHash, userAgentHash, requestId, now: now(),
          });
          const secure = secureCookiesEnabled(env, req);
          const challengeMaxAge = Math.max(0, Math.floor((Date.parse(challenge.expiresAt) - now()) / 1000));
          res.setHeader('Set-Cookie', adminChallengeCookie(challenge.token, challengeMaxAge, secure, env));
          json(res, 202, { mfaRequired: true, challengeExpiresAt: challenge.expiresAt });
          return;
        }
        if (user.role === 'admin') {
          const enrollmentChallenge = createAdminMfaChallenge(database, user.id, 'admin_mfa_enroll', now());
          const secure = secureCookiesEnabled(env, req);
          const challengeMaxAge = Math.max(0, Math.floor((Date.parse(enrollmentChallenge.expiresAt) - now()) / 1000));
          res.setHeader('Set-Cookie', [
            adminChallengeCookie(enrollmentChallenge.token, challengeMaxAge, secure, env),
            clearedCookie(sessionCookieName(env), secure),
          ]);
          json(res, 202, { mfaEnrollmentRequired: true, challengeExpiresAt: enrollmentChallenge.expiresAt });
          return;
        }
        const result = createAuthenticatedSession(database, {
          userId: user.id, requestId, userAgentHash, now: now(),
        });
        const newSource = recordSuccessfulLogin(database, {
          userId: user.id, sourceHash, userAgentHash, requestId, now: now(),
        });
        if (newSource) queueSecurityNotification({
          recipient: user.email, templateKey: 'sensitive_login', requestId,
          locale: String(req.headers['accept-language'] ?? '').toLowerCase().startsWith('en') ? 'en' : 'fr',
        });
        const secure = secureCookiesEnabled(env, req);
        res.setHeader('Set-Cookie', authCookie(result.token, Math.max(0, Math.floor((Date.parse(result.expiresAt) - now()) / 1000)), secure, env));
        json(res, 200, { user: result.user, expiresAt: result.expiresAt });
        return;
      }
      if (route === '/auth/logout') {
        logoutSession(database, session, requestId);
        res.setHeader('Set-Cookie', clearAuthCookies(secureCookiesEnabled(env, req), env));
        json(res, 200, { ok: true });
        return;
      }
      if (route === '/auth/mfa/enroll') {
        if (userAgentValue.length === 0 || !adminChallengeToken) {
          json(res, 401, { error: 'admin_mfa_challenge_required' });
          return;
        }
        const challenge = findAdminMfaChallenge(database, adminChallengeToken, 'admin_mfa_enroll', now());
        if (!challenge) {
          res.setHeader('Set-Cookie', clearedCookie(adminChallengeCookieName(env), secureCookiesEnabled(env, req)));
          json(res, 401, { error: 'admin_mfa_challenge_invalid' });
          return;
        }
        const mfaKey = decodeMfaEncryptionKey(env.TAKECASH_MFA_ENCRYPTION_KEY);
        const enrollment = beginAdminMfaEnrollment(database, challenge.userId, mfaKey, now());
        const secretBytes = decodeBase32(enrollment.secret);
        const uri = totpProvisioningUri(secretBytes, challenge.email);
        json(res, 200, {
          expiresAt: enrollment.expiresAt,
          authenticator: { secret: formatTotpSecret(secretBytes), uri, algorithm: 'SHA1', digits: 6, periodSeconds: 30 },
          recoveryCodes: 'Affichés une seule fois après confirmation. Ils ne peuvent pas être récupérés ultérieurement.',
        });
        return;
      }
      if (route === '/auth/mfa/confirm') {
        rejectUnknownKeys(body, ['code']);
        if (!adminChallengeToken) { json(res, 401, { error: 'admin_mfa_challenge_required' }); return; }
        const challenge = findAdminMfaChallenge(database, adminChallengeToken, 'admin_mfa_enroll', now());
        if (!challenge) { json(res, 401, { error: 'admin_mfa_challenge_invalid' }); return; }
        const mfaKey = decodeMfaEncryptionKey(env.TAKECASH_MFA_ENCRYPTION_KEY);
        const recoveryCodes = confirmAdminMfaEnrollment(database, challenge.userId, body.code, mfaKey, now());
        if (!recoveryCodes) {
          failAdminMfaChallenge(database, challenge.id, now());
          json(res, 400, { error: 'admin_mfa_code_invalid', message: 'Le code ne correspond pas. Réessaie ou redémarre l’enrôlement.' });
          return;
        }
        consumeAdminMfaChallenge(database, challenge.id, now());
        const result = createAuthenticatedSession(database, {
          userId: challenge.userId, requestId, userAgentHash, mfaVerified: true, now: now(),
        });
        appendSecurityEvent(database, {
          actorUserId: challenge.userId, eventType: 'auth.admin_mfa_enrolled',
          severity: 'critical', sourceHash, userAgentHash, requestId, now: now(),
        });
        const newSource = recordSuccessfulLogin(database, {
          userId: challenge.userId, sourceHash, userAgentHash, requestId, now: now(),
        });
        queueSecurityNotification({
          recipient: result.user.email, templateKey: 'security_settings_changed', requestId,
          locale: String(req.headers['accept-language'] ?? '').toLowerCase().startsWith('en') ? 'en' : 'fr',
        });
        if (newSource) queueSecurityNotification({
          recipient: result.user.email, templateKey: 'sensitive_login', requestId,
          locale: String(req.headers['accept-language'] ?? '').toLowerCase().startsWith('en') ? 'en' : 'fr',
        });
        const secure = secureCookiesEnabled(env, req);
        res.setHeader('Set-Cookie', [
          authCookie(result.token, Math.max(0, Math.floor((Date.parse(result.expiresAt) - now()) / 1000)), secure, env),
          clearedCookie(adminChallengeCookieName(env), secure),
        ]);
        json(res, 200, { user: result.user, expiresAt: result.expiresAt, recoveryCodes });
        return;
      }
      if (route === '/auth/mfa/verify') {
        rejectUnknownKeys(body, ['code', 'recoveryCode']);
        if (!adminChallengeToken) { json(res, 401, { error: 'admin_mfa_challenge_required' }); return; }
        const challenge = findAdminMfaChallenge(database, adminChallengeToken, 'admin_mfa_login', now());
        if (!challenge) {
          res.setHeader('Set-Cookie', clearedCookie(adminChallengeCookieName(env), secureCookiesEnabled(env, req)));
          json(res, 401, { error: 'admin_mfa_challenge_invalid' });
          return;
        }
        const mfaFailureKey = keyedFingerprint(rateLimitSecret, 'admin-mfa-login-failure', challenge.userId);
        const existingFailures = checkPersistentRateLimit(database, 'admin-mfa-login', mfaFailureKey, {
          limit: ADMIN_MFA_LOGIN_ATTEMPT_LIMIT,
          windowMs: ADMIN_MFA_LOGIN_WINDOW_MS,
          now: now(),
        });
        if (!existingFailures.allowed) {
          res.setHeader('Retry-After', String(existingFailures.retryAfterSeconds));
          res.setHeader('Set-Cookie', clearedCookie(adminChallengeCookieName(env), secureCookiesEnabled(env, req)));
          json(res, 429, { error: 'rate_limited', message: 'Trop de vérifications MFA. Réessaie après le délai indiqué.' });
          return;
        }
        const mfaKey = decodeMfaEncryptionKey(env.TAKECASH_MFA_ENCRYPTION_KEY);
        const verified = verifyAdminMfa(database, challenge.userId, body, mfaKey, now());
        if (!verified) {
          failAdminMfaChallenge(database, challenge.id, now());
          const failedAttempts = rateLimit(
            'admin-mfa-login', mfaFailureKey,
            ADMIN_MFA_LOGIN_ATTEMPT_LIMIT, ADMIN_MFA_LOGIN_WINDOW_MS,
          );
          appendSecurityEvent(database, {
            actorUserId: challenge.userId, eventType: 'auth.admin_mfa_failed',
            severity: 'warning', sourceHash, userAgentHash, requestId, now: now(),
          });
          if (!failedAttempts.allowed) {
            res.setHeader('Retry-After', String(failedAttempts.retryAfterSeconds));
            res.setHeader('Set-Cookie', clearedCookie(adminChallengeCookieName(env), secureCookiesEnabled(env, req)));
            json(res, 429, { error: 'rate_limited', message: 'Trop de vérifications MFA. Réessaie après le délai indiqué.' });
            return;
          }
          json(res, 401, { error: 'admin_mfa_code_invalid', message: 'Code de sécurité invalide ou déjà utilisé.' });
          return;
        }
        if (!consumeAdminMfaChallenge(database, challenge.id, now())) {
          json(res, 401, { error: 'admin_mfa_challenge_invalid' });
          return;
        }
        const result = createAuthenticatedSession(database, {
          userId: challenge.userId, requestId, userAgentHash, mfaVerified: true, now: now(),
        });
        clearPersistentRateLimit(database, 'admin-mfa-login', mfaFailureKey);
        const newSource = recordSuccessfulLogin(database, {
          userId: challenge.userId, sourceHash, userAgentHash, requestId, now: now(),
        });
        if (newSource) queueSecurityNotification({
          recipient: challenge.email, templateKey: 'sensitive_login', requestId,
          locale: String(req.headers['accept-language'] ?? '').toLowerCase().startsWith('en') ? 'en' : 'fr',
        });
        appendSecurityEvent(database, {
          actorUserId: challenge.userId,
          eventType: verified.method === 'recovery_code' ? 'auth.admin_recovery_code_used' : 'auth.admin_totp_verified',
          severity: verified.method === 'recovery_code' ? 'critical' : 'info', sourceHash, userAgentHash, requestId, now: now(),
        });
        const secure = secureCookiesEnabled(env, req);
        res.setHeader('Set-Cookie', [
          authCookie(result.token, Math.max(0, Math.floor((Date.parse(result.expiresAt) - now()) / 1000)), secure, env),
          clearedCookie(adminChallengeCookieName(env), secure),
        ]);
        json(res, 200, { user: result.user, expiresAt: result.expiresAt });
        return;
      }
      if (route === '/auth/email-verification/request' || route === '/auth/recovery/request') {
        rejectUnknownKeys(body, ['email']);
        const purpose = route === '/auth/email-verification/request' ? 'email_verification' : 'password_recovery';
        const requestedEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const emailHash = keyedFingerprint(rateLimitSecret, `${purpose}-identity`, requestedEmail || 'invalid-email');
        const identityRate = rateLimit(purpose, emailHash, 3, 60 * 60 * 1000);
        if (identityRate.allowed && securityEmailService.configured) {
          const user = database.prepare('SELECT * FROM users WHERE email = ? AND state = \'active\'').get(requestedEmail);
          const eligible = user && (purpose !== 'email_verification' || !user.email_verified_at);
          if (eligible) {
            const issued = issueAccountSecurityToken(database, {
              userId: user.id,
              purpose,
              now: now(),
              ttlMs: purpose === 'email_verification'
                ? emailExpiration.verificationTtlMs : emailExpiration.recoveryTtlMs,
            });
            if (issued) {
              const queued = queueSecurityTokenEmail(req, {
                user,
                purpose,
                token: issued.token,
                expiresAt: issued.expiresAt,
                requestId,
                onFailure: accountTokenDeliveryFailureHandler({
                  database, userId: user.id, purpose,
                  tokenHash: hashAccountSecurityToken(purpose, issued.token),
                  now, sourceHash, userAgentHash, requestId,
                }),
              });
              if (queued.status !== 'queued') {
                revokeAccountSecurityToken(database, {
                  userId: user.id, purpose, token: issued.token, now: now(),
                });
                appendSecurityEvent(database, {
                  actorUserId: user.id, eventType: `auth.${purpose}_delivery_unavailable`,
                  severity: 'warning', sourceHash, userAgentHash, requestId, now: now(),
                });
              } else {
                appendSecurityEvent(database, {
                  actorUserId: user.id, eventType: `auth.${purpose}_requested`,
                  severity: 'info', sourceHash, userAgentHash, requestId, now: now(),
                });
              }
            }
          }
        }
        const message = securityEmailService.configured
          ? 'Si un compte éligible correspond à cette adresse, TAKECASH tentera de transmettre les instructions. La livraison n’est pas garantie.'
          : 'Le service d’e-mail n’est pas configuré dans cet environnement; aucun message n’a été envoyé.';
        await jsonAfterMinimumDelay(res, 200, { message }, requestStartedAt);
        return;
      }
      if (route === '/auth/verify-email') {
        rejectUnknownKeys(body, ['token']);
        const verified = verifyEmailAddress(database, body.token, { now: now(), requestId });
        if (!verified) {
          json(res, 400, { error: 'email_verification_invalid', message: 'Ce lien a expiré, a déjà été utilisé ou est invalide.' });
          return;
        }
        appendSecurityEvent(database, {
          actorUserId: verified.userId, eventType: 'auth.email_verified',
          severity: 'info', sourceHash, userAgentHash, requestId, now: now(),
        });
        json(res, 200, { message: 'Adresse e-mail vérifiée. Tu peux maintenant te connecter.' });
        return;
      }
      if (route === '/auth/email-change/request') {
        if (!session) { json(res, 401, { error: 'authentication_required' }); return; }
        rejectUnknownKeys(body, ['email', 'currentPassword']);
        if (session.user.role === 'admin' && !adminMfaFresh(database, session, now())) {
          json(res, 403, { error: 'admin_mfa_step_up_required', message: 'Confirme un code MFA récent avant de modifier l’adresse du compte.' });
          return;
        }
        const requestedEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const userKey = keyedFingerprint(rateLimitSecret, 'email-change-user', session.user.id);
        const targetKey = keyedFingerprint(rateLimitSecret, 'email-change-target', requestedEmail || 'invalid-email');
        const userLimit = rateLimit('email-change-user', userKey, 3, 24 * 60 * 60 * 1000);
        const targetLimit = rateLimit('email-change-target', targetKey, 3, 24 * 60 * 60 * 1000);
        if (!userLimit.allowed || !targetLimit.allowed) {
          res.setHeader('Retry-After', String(Math.max(userLimit.retryAfterSeconds, targetLimit.retryAfterSeconds)));
          json(res, 429, { error: 'rate_limited', message: 'Trop de demandes de changement d’adresse. Réessaie demain.' });
          return;
        }
        const change = await issueEmailChangeToken(database, {
          userId: session.user.id,
          email: requestedEmail,
          currentPassword: body.currentPassword,
          requestId,
          now: now(),
          ttlMs: emailExpiration.emailChangeTtlMs,
        });
        const queued = queueSecurityTokenEmail(req, {
          user: session.user,
          recipient: change.newEmail,
          purpose: 'email_change',
          token: change.token,
          expiresAt: change.expiresAt,
          requestId,
          onFailure: emailChangeTokenDeliveryFailureHandler({
            database, userId: session.user.id, tokenHash: hashEmailChangeToken(change.token),
            now, sourceHash, userAgentHash, requestId,
          }),
        });
        if (queued.status !== 'queued') {
          revokeEmailChangeToken(database, { userId: session.user.id, token: change.token, now: now() });
          appendSecurityEvent(database, {
            actorUserId: session.user.id, eventType: 'auth.email_change_delivery_unavailable',
            severity: 'warning', sourceHash, userAgentHash, requestId, now: now(),
          });
          json(res, 503, {
            error: 'email_delivery_unavailable',
            message: 'L’adresse actuelle reste inchangée. Aucun lien de confirmation n’a été mis en file.',
          });
          return;
        }
        json(res, 202, {
          message: 'Une tentative d’envoi du lien a été mise en file. L’adresse actuelle reste utilisée jusqu’à confirmation; la livraison n’est pas garantie.',
        });
        return;
      }
      if (route === '/auth/verify-email-change') {
        rejectUnknownKeys(body, ['token']);
        const changed = completeEmailChange(database, body.token, { now: now(), requestId });
        if (!changed) {
          json(res, 400, { error: 'email_change_token_invalid', message: 'Ce lien a expiré, a déjà été utilisé ou ne peut plus être appliqué.' });
          return;
        }
        const locale = String(req.headers['accept-language'] ?? '').toLowerCase().startsWith('en') ? 'en' : 'fr';
        queueSecurityNotification({
          recipient: changed.previousEmail, templateKey: 'security_settings_changed', requestId, locale,
        });
        queueSecurityNotification({
          recipient: changed.email, templateKey: 'security_settings_changed', requestId, locale,
        });
        json(res, 200, { message: 'Votre nouvelle adresse a été confirmée et enregistrée.' });
        return;
      }
      if (route === '/auth/recovery/complete') {
        rejectUnknownKeys(body, ['token', 'password']);
        const recovered = await completePasswordRecovery(database, { ...body, requestId, now: now() });
        if (!recovered) {
          json(res, 400, { error: 'recovery_token_invalid', message: 'Ce lien a expiré, a déjà été utilisé ou est invalide.' });
          return;
        }
        queueSecurityNotification({
          recipient: recovered.email, templateKey: 'password_changed', requestId,
          locale: String(req.headers['accept-language'] ?? '').toLowerCase().startsWith('en') ? 'en' : 'fr',
        });
        json(res, 200, { message: 'Mot de passe modifié. Les sessions existantes ont été fermées.' });
        return;
      }
      if (route === '/leaderboard/disputes') {
        if (!session) { json(res, 401, { error: 'authentication_required' }); return; }
        const disputeKey = keyedFingerprint(rateLimitSecret, 'contest-dispute-user', session.user.id);
        const rate = rateLimit('contest-dispute', disputeKey, 5, 60 * 60 * 1000);
        if (!rate.allowed) {
          res.setHeader('Retry-After', String(rate.retryAfterSeconds));
          json(res, 429, { error: 'rate_limited' });
          return;
        }
        const result = createDispute(database, { ...body, userId: session.user.id, requestId, now });
        json(res, 201, result);
        return;
      }
      if (route === '/privacy/deletion-requests') {
        if (!session) { json(res, 401, { error: 'authentication_required' }); return; }
        rejectUnknownKeys(body, []);
        const result = createAccountDeletionRequest(database, { userId: session.user.id, requestId, now: now() });
        json(res, result.created ? 201 : 200, result);
        return;
      }
      if (route === '/privacy/deletion-requests/withdraw') {
        if (!session) { json(res, 401, { error: 'authentication_required' }); return; }
        rejectUnknownKeys(body, ['deletionRequestId']);
        const result = withdrawAccountDeletionRequest(database, {
          deletionRequestId: body.deletionRequestId, userId: session.user.id, requestId, now: now(),
        });
        json(res, 200, result);
        return;
      }
      if (route === '/admin/privacy/deletion-requests/review') {
        rejectUnknownKeys(body, ['deletionRequestId', 'decision', 'reason']);
        const result = reviewAccountDeletionRequest(database, {
          ...body, reviewerUserId: session.user.id, requestId, now: now(),
        });
        json(res, 200, result);
        return;
      }
      if (route === '/admin/privacy/deletion-requests/complete') {
        rejectUnknownKeys(body, ['deletionRequestId', 'acknowledgeRetainedRecords', 'reason']);
        const result = completeAccountDeletionRequest(database, {
          ...body, reviewerUserId: session.user.id, requestId, now: now(),
        });
        json(res, 200, result);
        return;
      }
      if (route === '/admin/financial/reconciliations') {
        rejectUnknownKeys(body, [
          'contestId', 'providerId', 'amountCents', 'externalReference', 'idempotencyKey',
          'evidenceReference', 'evidenceSha256', 'evidenceReason',
        ]);
        const result = createFinancialReconciliation(database, {
          ...body, submittedByUserId: session.user.id, requestId, now: now(),
        });
        json(res, result.created ? 201 : 200, result);
        return;
      }
      if (route === '/admin/financial/reconciliations/evidence') {
        rejectUnknownKeys(body, [
          'reconciliationId', 'evidenceReference', 'evidenceSha256', 'idempotencyKey', 'reason',
        ]);
        const result = addFinancialEvidenceRevision(database, {
          ...body, submittedByUserId: session.user.id, requestId, now: now(),
        });
        json(res, result.created ? 201 : 200, result);
        return;
      }
      if (route === '/admin/financial/reconciliations/review') {
        rejectUnknownKeys(body, ['reconciliationId', 'evidenceId', 'decision', 'reason']);
        const result = reviewFinancialReconciliation(database, {
          ...body, reviewerUserId: session.user.id, requestId, now: now(),
        });
        json(res, 200, result);
        return;
      }
      if (route === '/admin/financial/funding-pool/reconciliations') {
        rejectUnknownKeys(body, [
          'providerId', 'amountCents', 'externalReference', 'idempotencyKey',
          'evidenceReference', 'evidenceSha256', 'evidenceReason',
        ]);
        const result = createFundingPoolReconciliation(database, {
          ...body, submittedByUserId: session.user.id, requestId, now: now(),
        });
        json(res, result.created ? 201 : 200, result);
        return;
      }
      if (route === '/admin/financial/funding-pool/reconciliations/evidence') {
        rejectUnknownKeys(body, [
          'reconciliationId', 'evidenceReference', 'evidenceSha256', 'idempotencyKey', 'reason',
        ]);
        const result = addFundingPoolEvidenceRevision(database, {
          ...body, submittedByUserId: session.user.id, requestId, now: now(),
        });
        json(res, result.created ? 201 : 200, result);
        return;
      }
      if (route === '/admin/financial/funding-pool/reconciliations/review') {
        rejectUnknownKeys(body, ['reconciliationId', 'evidenceId', 'decision', 'reason']);
        const result = reviewFundingPoolReconciliation(database, {
          ...body, reviewerUserId: session.user.id, requestId, now: now(),
        });
        json(res, 200, result);
        return;
      }
      if (route === '/admin/financial/reversals') {
        rejectUnknownKeys(body, [
          'sourceKind', 'reconciliationId', 'reversalType', 'amountCents',
          'externalReference', 'idempotencyKey', 'reason',
        ]);
        const result = createFinancialReceiptReversal(database, {
          ...body, submittedByUserId: session.user.id, requestId, now: now(),
        });
        json(res, result.created ? 201 : 200, result);
        return;
      }
      if (route === '/admin/financial/reversals/review') {
        rejectUnknownKeys(body, ['reversalId', 'decision', 'reason']);
        const result = reviewFinancialReceiptReversal(database, {
          ...body, reviewerUserId: session.user.id, requestId, now: now(),
        });
        json(res, 200, result);
        return;
      }
      if (route === '/admin/financial/rewards/fund') {
        rejectUnknownKeys(body, ['contestId', 'reason']);
        const result = fundCycleRewards(database, {
          ...body, actorUserId: session.user.id, requestId, now: now(),
        });
        json(res, 200, result);
        return;
      }
      if (route === '/admin/contests/start') {
        authorizeAdmin(database, session, {
          requestId, action: 'admin.contest_cycle_start_requested', targetKind: 'contest',
          reason: 'Administrateur a demandé l’ouverture du prochain cycle après contrôle de financement obligatoire.',
        });
        json(res, 201, { contest: startInitialContest(database, session.user.id, requestId) });
        return;
      }
      if (route === '/admin/contests/finalize-due') {
        authorizeAdmin(database, session, {
          requestId, action: 'admin.finalization_requested', targetKind: 'contest',
          reason: 'Demande de contrôle des cycles échus; approbation humaine explicite toujours requise.',
        });
        json(res, 200, { results: finalizeExpiredContests(database, now()) });
        return;
      }
      if (route === '/admin/contests/approve-finalization') {
        const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 240) : '';
        authorizeAdmin(database, session, {
          requestId, action: 'admin.finalization_review_submitted', targetKind: 'contest',
          targetId: typeof body.contestId === 'string' ? body.contestId : null,
          reason: reason || 'Tentative de revue finale sans motif valide.',
        });
        const result = approveContestFinalization(database, {
          contestId: body.contestId,
          reviewerUserId: session.user.id,
          reason: body.reason,
          requestId,
          now: now(),
        });
        json(res, 200, result);
        return;
      }
      if (route === '/admin/contests/correct-event') {
        json(res, 200, { result: applyVerifiedEventCorrection(database, { ...body, actorUserId: session.user.id, requestId }) });
        return;
      }
      if (route === '/admin/disputes/resolve') {
        json(res, 200, { dispute: resolveDispute(database, { ...body, actorUserId: session.user.id, requestId }) });
        return;
      }
      json(res, 404, { error: 'not_found' });
    } catch (error) {
      if (error instanceof AuthError) {
        let progressiveDelayMs = 0;
        if (route === '/auth/login') {
          const candidate = typeof body?.email === 'string'
            ? database.prepare('SELECT id FROM users WHERE email = ?').get(body.email.trim().toLowerCase()) : null;
          if (error.code === 'invalid_credentials') {
            try {
              progressiveDelayMs = recordPersistentLoginFailure(database, sourceHash, { now: now() }).delayMs;
            } catch { /* Authentication keeps its safe response if throttle telemetry is unavailable. */ }
          }
          try {
            appendSecurityEvent(database, {
              actorUserId: candidate?.id ?? null,
              eventType: 'auth.login_failed', severity: 'warning',
              sourceHash, subjectHash: identityHash, userAgentHash, requestId, now: now(),
            });
          } catch { /* Failed auth must not leak request details or hide its safe response. */ }
        }
        if (progressiveDelayMs > 0) {
          try { await sleep(progressiveDelayMs); } catch { /* A response-delay failure must not change the auth result. */ }
        }
        json(res, error.status, { error: error.code, message: error.message });
        return;
      }
      if (error instanceof MfaError) {
        json(res, error.status, { error: error.code, message: error.message });
        return;
      }
      const serviceCodes = [
        'CONTEST_EXISTS', 'CONTEST_NOT_CORRECTABLE', 'EVENT_NOT_FOUND', 'EVENT_ALREADY_CORRECTED',
        'INVALID_ADJUSTMENT', 'INVALID_REASON', 'INVALID_DISPUTE', 'DISPUTE_WINDOW_CLOSED',
        'SCRYPT_QUEUE_FULL', 'NO_CONTEST_ACTIVITY', 'DISPUTE_NOT_OPEN', 'FINALIZATION_NOT_REVIEWABLE',
        'FINALIZATION_NOT_DUE', 'FINALIZATION_HAS_OPEN_DISPUTES',
        'FINALIZATION_INSUFFICIENT_PARTICIPANTS', 'FINALIZATION_SNAPSHOT_MISSING',
        'FINALIZATION_SNAPSHOT_INCOMPLETE', 'FINALIZATION_ALREADY_APPROVED',
        'FINALIZATION_REVIEWER_HANDLED_DISPUTE', 'ADMIN_REQUIRED',
        'INVALID_INPUT', 'CONTEST_NOT_FOUND', 'RECONCILIATION_NOT_FOUND', 'EVIDENCE_NOT_FOUND',
        'EVIDENCE_REVISION_CHANGED', 'PROVIDER_NOT_APPROVED',
        'INVALID_RECONCILIATION_AMOUNT', 'INVALID_RECONCILIATION_REFERENCE', 'INVALID_IDEMPOTENCY_KEY',
        'MISSING_FINANCIAL_EVIDENCE', 'INVALID_RECONCILIATION_DECISION', 'INDEPENDENT_REVIEW_REQUIRED',
        'RECONCILIATION_ALREADY_REVIEWED', 'RECONCILIATION_ALREADY_APPROVED',
        'RECONCILIATION_DUPLICATE_REFERENCE', 'IDEMPOTENCY_CONFLICT', 'CYCLE_NOT_FINALIZED',
        'NO_REWARDS_TO_FUND', 'INSUFFICIENT_VERIFIED_FUNDS', 'PAYMENTS_DISABLED',
        'PAYOUT_STATE_INVALID', 'FUNDING_INVARIANT_BROKEN', 'REWARDS_ALREADY_FUNDED',
        'INVALID_REVERSAL_SOURCE', 'INVALID_REVERSAL_TYPE', 'INVALID_REVERSAL_AMOUNT',
        'INVALID_REVERSAL_REFERENCE', 'RECEIPT_NOT_APPROVED', 'REVERSAL_EXCEEDS_SOURCE',
        'REVERSAL_DUPLICATE_REFERENCE', 'REVERSAL_NOT_FOUND', 'REVERSAL_ALREADY_REVIEWED',
        'INVALID_PRIVACY_REQUEST', 'PRIVACY_ACCOUNT_NOT_FOUND', 'PRIVACY_REQUEST_NOT_ELIGIBLE',
        'DELETION_REQUEST_NOT_FOUND', 'DELETION_REQUEST_INVALID_STATE', 'INVALID_PRIVACY_DECISION',
        'PRIVACY_INDEPENDENT_REVIEW_REQUIRED', 'DATA_ERASURE_ACK_REQUIRED',
      ];
      if (serviceCodes.includes(error?.code)) {
        const [status, code] = mapServiceError(error);
        json(res, status, { error: code, message: error.message });
        return;
      }
      try {
        appendAudit(database, {
          actorUserId: session?.user.id ?? null,
          action: 'system.request_failed',
          targetKind: 'request',
          reason: `Requête ${route} échouée (${error?.code ?? error?.name ?? 'error'}).`,
          requestId,
        });
      } catch { /* Preserve the original safe error response. */ }
      json(res, 500, { error: 'internal_error', requestId });
    }
  };
  const server = createServer((req, res) => {
    void handleRequest(req, res).catch(() => {
      if (res.headersSent || res.destroyed) {
        res.destroy();
        return;
      }
      try {
        commonSecurityHeaders(res, req, env);
        const requestId = res.getHeader('X-Request-Id') ?? randomUUID();
        json(res, 500, { error: 'internal_error', requestId });
      } catch {
        res.destroy();
      }
    });
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 20_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 100;
  server.securityEmailService = securityEmailService;
  return server;
}
