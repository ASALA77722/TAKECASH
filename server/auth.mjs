import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  ADMIN_IDLE_TIMEOUT_MS,
  CURRENT_PASSWORD_SCRYPT_PROFILE,
  createId,
  createSessionToken,
  hashPassword,
  hashSessionToken,
  normalizeEmail,
  nowIso,
  rehashVerifiedPassword,
  sessionExpiry,
  verifyPassword,
  validatePassword,
} from './security.mjs';
import { appendAudit } from './audit.mjs';
import { appendSecurityEvent } from './security-controls.mjs';

export class AuthError extends Error {
  constructor(message, status = 400, code = 'auth_error') {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
  }
}

function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    pseudonym: row.pseudonym ?? null,
    role: row.role,
    createdAt: row.created_at,
    emailVerifiedAt: row.email_verified_at ?? null,
    emailVerificationRequired: Boolean(row.email_verification_required),
  };
}

async function rehashLegacyPasswordAfterLogin(database, user, password) {
  if (user.password_n === CURRENT_PASSWORD_SCRYPT_PROFILE.n
    && user.password_r === CURRENT_PASSWORD_SCRYPT_PROFILE.r
    && user.password_p === CURRENT_PASSWORD_SCRYPT_PROFILE.p) return;
  const upgraded = await rehashVerifiedPassword(password);
  const oldSalt = Buffer.from(user.password_salt);
  const oldHash = Buffer.from(user.password_hash);
  database.prepare(`
    UPDATE users
    SET password_salt = ?, password_hash = ?, password_n = ?, password_r = ?, password_p = ?, updated_at = ?
    WHERE id = ? AND password_salt = ? AND password_hash = ?
      AND password_n = ? AND password_r = ? AND password_p = ?
  `).run(
    upgraded.salt, upgraded.hash, upgraded.n, upgraded.r, upgraded.p, new Date().toISOString(),
    user.id, oldSalt, oldHash, user.password_n, user.password_r, user.password_p,
  );
}

export async function registerMember(database, { email: rawEmail, password, pseudonym = null, requestId }) {
  const email = normalizeEmail(rawEmail);
  if (!email) throw new AuthError('Adresse e-mail invalide.', 400, 'invalid_email');
  if (!validatePassword(password, { email })) throw new AuthError('Le mot de passe doit contenir entre 14 et 128 caractères et ne pas être courant ou dérivé du compte.', 400, 'invalid_password');
  if (pseudonym !== null && (typeof pseudonym !== 'string' || pseudonym.trim().length < 1 || pseudonym.trim().length > 40)) {
    throw new AuthError('Le pseudo doit contenir de 1 à 40 caractères.', 400, 'invalid_pseudonym');
  }

  const passwordData = await hashPassword(password, { email });
  const id = createId();
  const timestamp = nowIso();
  try {
    database.transaction(() => {
      database.prepare(`
        INSERT INTO users (
          id, email, pseudonym, password_salt, password_hash, password_n, password_r,
          password_p, role, state, created_at, updated_at, email_verified_at, email_verification_required
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'member', 'active', ?, ?, NULL, 1)
      `).run(
        id,
        email,
        pseudonym?.trim() || null,
        passwordData.salt,
        passwordData.hash,
        passwordData.n,
        passwordData.r,
        passwordData.p,
        timestamp,
        timestamp,
      );
      appendAudit(database, {
        actorUserId: id,
        action: 'member.registered',
        targetKind: 'user',
        targetId: id,
        reason: 'Compte membre créé; vérification de l’adresse e-mail requise avant connexion.',
        requestId,
      });
    }).immediate();
  } catch (error) {
    if (error?.code === 'SQLITE_CONSTRAINT_UNIQUE' || String(error?.message).includes('users.email')) {
      throw new AuthError('Impossible de créer ce compte avec ces informations.', 409, 'registration_conflict');
    }
    throw error;
  }
  return publicUser(database.prepare('SELECT * FROM users WHERE id = ?').get(id));
}

export async function verifyLoginCredentials(database, { email: rawEmail, password }) {
  const email = normalizeEmail(rawEmail) ?? '';
  const user = email ? database.prepare('SELECT * FROM users WHERE email = ?').get(email) : null;
  const passwordMatches = await verifyPassword(password, user);
  if (!user || !passwordMatches || user.state !== 'active') {
    throw new AuthError('E-mail ou mot de passe incorrect.', 401, 'invalid_credentials');
  }
  if (user.role !== 'admin' && user.email_verification_required && !user.email_verified_at) {
    throw new AuthError('Vérifie ton adresse e-mail avant de te connecter.', 403, 'email_verification_required');
  }
  await rehashLegacyPasswordAfterLogin(database, user, password);
  return publicUser(user);
}

export function createAuthenticatedSession(database, { userId, requestId, userAgentHash = null, mfaVerified = false, now = Date.now() }) {
  const user = database.prepare('SELECT * FROM users WHERE id = ? AND state = \'active\'').get(userId);
  if (!user) throw new AuthError('Le compte n’est pas actif.', 403, 'account_inactive');
  if (user.role !== 'admin' && user.email_verification_required && !user.email_verified_at) {
    throw new AuthError('Vérifie ton adresse e-mail avant de te connecter.', 403, 'email_verification_required');
  }
  if (user.role === 'admin' && (!mfaVerified || !database.prepare(`
    SELECT 1 FROM admin_mfa_credentials WHERE user_id = ? AND enabled_at IS NOT NULL
  `).get(userId))) {
    throw new AuthError('L’authentification multifacteur administrateur est obligatoire.', 403, 'admin_mfa_required');
  }

  const token = createSessionToken();
  const id = createId();
  const timestamp = new Date(now).toISOString();
  const expiresAt = sessionExpiry(now, user.role);
  database.transaction(() => {
    database.prepare(`
      DELETE FROM auth_sessions
      WHERE expires_at <= ? OR (revoked_at IS NOT NULL AND revoked_at <= ?)
    `).run(timestamp, new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString());
    database.prepare(`
      INSERT INTO auth_sessions (
        id, user_id, token_hash, created_at, expires_at, last_seen_at,
        user_agent_hash, last_mfa_verified_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, user.id, hashSessionToken(token), timestamp, expiresAt, timestamp,
      userAgentHash, user.role === 'admin' ? timestamp : null);
    appendAudit(database, {
      actorUserId: user.id,
      action: 'auth.session_created',
      targetKind: 'session',
      targetId: id,
      reason: user.role === 'admin'
        ? 'Connexion administrateur créée après validation MFA.'
        : 'Connexion membre créée après vérification de l’adresse e-mail.',
      requestId,
    });
  }).immediate();

  return { user: publicUser(user), token, expiresAt };
}

export async function loginMember(database, { email, password, requestId, userAgentHash = null, now = Date.now() }) {
  const user = await verifyLoginCredentials(database, { email, password });
  if (user.role === 'admin') {
    throw new AuthError('Les comptes administrateur doivent terminer leur authentification MFA.', 403, 'admin_mfa_required');
  }
  return createAuthenticatedSession(database, { userId: user.id, requestId, userAgentHash, now });
}

export function getSession(database, token, {
  userAgentHash = null,
  sourceHash = null,
  requestId = 'session-check',
  now = Date.now(),
} = {}) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 100) return null;
  const tokenHash = hashSessionToken(token);
  const session = database.prepare(`
    SELECT sessions.id AS session_id, sessions.user_id, sessions.expires_at,
      sessions.last_seen_at, sessions.revoked_at, sessions.user_agent_hash,
      sessions.last_mfa_verified_at,
      users.id, users.email, users.pseudonym, users.role, users.state,
      users.created_at, users.email_verified_at, users.email_verification_required
    FROM auth_sessions AS sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ?
  `).get(tokenHash);
  if (!session || session.revoked_at || session.state !== 'active') return null;

  const nowIsoValue = new Date(now).toISOString();
  if (Date.parse(session.expires_at) <= now) {
    database.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(nowIsoValue, session.session_id);
    return null;
  }
  if (session.role === 'admin') {
    const idleMs = now - Date.parse(session.last_seen_at);
    const hasMfa = database.prepare(`
      SELECT 1 FROM admin_mfa_credentials WHERE user_id = ? AND enabled_at IS NOT NULL
    `).get(session.user_id);
    if (!hasMfa || !session.last_mfa_verified_at || idleMs > ADMIN_IDLE_TIMEOUT_MS) {
      database.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(nowIsoValue, session.session_id);
      appendSecurityEvent(database, {
        actorUserId: session.user_id,
        eventType: hasMfa ? 'auth.admin_session_idle_expired' : 'auth.admin_session_without_mfa_revoked',
        severity: 'warning', sourceHash, userAgentHash, requestId, now,
      });
      return null;
    }
  }

  if (session.user_agent_hash && userAgentHash && session.user_agent_hash !== userAgentHash) {
    database.transaction(() => {
      database.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(nowIsoValue, session.session_id);
      appendAudit(database, {
        actorUserId: session.user_id,
        action: 'auth.session_revoked_user_agent_change',
        targetKind: 'session',
        targetId: session.session_id,
        reason: 'Session révoquée après changement du profil navigateur associé.',
        requestId,
      });
      appendSecurityEvent(database, {
        actorUserId: session.user_id,
        eventType: 'auth.session_user_agent_mismatch',
        severity: 'critical', sourceHash, userAgentHash, requestId, now,
      });
    }).immediate();
    return null;
  }

  if (now - Date.parse(session.last_seen_at) >= 5 * 60 * 1000) {
    database.prepare('UPDATE auth_sessions SET last_seen_at = ? WHERE id = ? AND revoked_at IS NULL').run(nowIsoValue, session.session_id);
  }
  return { sessionId: session.session_id, user: publicUser(session) };
}

export function logoutSession(database, session, requestId) {
  if (!session) return;
  const timestamp = nowIso();
  database.transaction(() => {
    database.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(timestamp, session.sessionId);
    appendAudit(database, {
      actorUserId: session.user.id,
      action: 'auth.session_revoked',
      targetKind: 'session',
      targetId: session.sessionId,
      reason: 'Déconnexion demandée.',
      requestId,
    });
  }).immediate();
}

function hashSecurityToken(purpose, token) {
  return createHash('sha256').update(`takecash-account-token-v1:${purpose}:${token}`, 'utf8').digest('hex');
}

export function hashAccountSecurityToken(purpose, token) {
  if (!['email_verification', 'password_recovery'].includes(purpose)
    || typeof token !== 'string' || token.length < 40 || token.length > 100) return null;
  return hashSecurityToken(purpose, token);
}

export function revokeAccountSecurityTokenByHash(database, { userId, purpose, tokenHash, now = Date.now() }) {
  if (!['email_verification', 'password_recovery'].includes(purpose)
    || typeof tokenHash !== 'string' || !/^[a-f0-9]{64}$/i.test(tokenHash)) return false;
  const timestamp = new Date(now).toISOString();
  return database.prepare(`
    UPDATE auth_security_tokens SET consumed_at = ?
    WHERE user_id = ? AND purpose = ? AND token_hash = ? AND consumed_at IS NULL
  `).run(timestamp, userId, purpose, tokenHash).changes === 1;
}

export function issueAccountSecurityToken(database, { userId, purpose, now = Date.now(), ttlMs }) {
  if (!['email_verification', 'password_recovery'].includes(purpose)) throw new TypeError('Invalid account token purpose.');
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(ttlMs) || ttlMs < 1) throw new TypeError('Invalid account token lifetime.');
  const user = database.prepare("SELECT id FROM users WHERE id = ? AND state = 'active'").get(userId);
  if (!user) return null;
  const token = randomBytes(32).toString('base64url');
  const timestamp = new Date(now).toISOString();
  const expiresAt = new Date(now + ttlMs).toISOString();
  database.transaction(() => {
    database.prepare(`
      UPDATE auth_security_tokens SET consumed_at = ?
      WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL
    `).run(timestamp, userId, purpose);
    database.prepare(`
      INSERT INTO auth_security_tokens (id, user_id, purpose, token_hash, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(randomUUID(), userId, purpose, hashSecurityToken(purpose, token), timestamp, expiresAt);
  }).immediate();
  return { token, expiresAt };
}

export function revokeAccountSecurityToken(database, { userId, purpose, token, now = Date.now() }) {
  const tokenHash = hashAccountSecurityToken(purpose, token);
  if (!tokenHash) return false;
  return revokeAccountSecurityTokenByHash(database, { userId, purpose, tokenHash, now });
}

export function hashEmailChangeToken(token) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 100) return null;
  return createHash('sha256').update(`takecash-email-change-v1:${token}`, 'utf8').digest('hex');
}

export async function issueEmailChangeToken(database, {
  userId, email: rawEmail, currentPassword, requestId, now = Date.now(), ttlMs,
}) {
  const newEmail = normalizeEmail(rawEmail);
  if (!newEmail) throw new AuthError('Adresse e-mail invalide.', 400, 'invalid_email');
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(ttlMs) || ttlMs < 1) throw new TypeError('Invalid email change token lifetime.');
  const user = database.prepare("SELECT * FROM users WHERE id = ? AND state = 'active'").get(userId);
  if (!user) throw new AuthError('Session invalide. Reconnecte-toi avant de continuer.', 401, 'authentication_required');
  if (!(await verifyPassword(currentPassword, user))) {
    throw new AuthError('Le mot de passe actuel est incorrect.', 401, 'invalid_credentials');
  }
  if (newEmail === user.email.toLowerCase()) {
    throw new AuthError('Cette adresse est déjà associée au compte.', 400, 'email_unchanged');
  }
  if (database.prepare('SELECT 1 FROM users WHERE email = ? AND id <> ?').get(newEmail, userId)) {
    throw new AuthError('Cette adresse ne peut pas être utilisée.', 409, 'email_unavailable');
  }

  const token = randomBytes(32).toString('base64url');
  const timestamp = new Date(now).toISOString();
  const expiresAt = new Date(now + ttlMs).toISOString();
  try {
    database.transaction(() => {
      const collision = database.prepare('SELECT 1 FROM users WHERE email = ? AND id <> ?').get(newEmail, userId);
      if (collision) throw new AuthError('Cette adresse ne peut pas être utilisée.', 409, 'email_unavailable');
      database.prepare(`
        UPDATE auth_email_change_tokens SET consumed_at = ?
        WHERE user_id = ? AND consumed_at IS NULL
      `).run(timestamp, userId);
      database.prepare(`
        INSERT INTO auth_email_change_tokens (
          id, user_id, new_email, token_hash, created_at, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?)
      `).run(randomUUID(), userId, newEmail, hashEmailChangeToken(token), timestamp, expiresAt);
      appendAudit(database, {
        actorUserId: userId,
        action: 'auth.email_change_requested',
        targetKind: 'user',
        targetId: userId,
        reason: 'Demande de changement d’adresse créée; l’adresse active reste inchangée jusqu’à confirmation.',
        requestId,
      });
      appendSecurityEvent(database, {
        actorUserId: userId, eventType: 'auth.email_change_requested',
        severity: 'warning', requestId, now,
      });
    }).immediate();
  } catch (error) {
    if (error instanceof AuthError) throw error;
    if (error?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      throw new AuthError('Cette adresse ne peut pas être utilisée.', 409, 'email_unavailable');
    }
    throw error;
  }
  return { userId, currentEmail: user.email, newEmail, token, expiresAt };
}

export function revokeEmailChangeTokenByHash(database, { userId, tokenHash, now = Date.now() }) {
  if (typeof tokenHash !== 'string' || !/^[a-f0-9]{64}$/i.test(tokenHash)) return false;
  return database.prepare(`
    UPDATE auth_email_change_tokens SET consumed_at = ?
    WHERE user_id = ? AND token_hash = ? AND consumed_at IS NULL
  `).run(new Date(now).toISOString(), userId, tokenHash).changes === 1;
}

export function revokeEmailChangeToken(database, { userId, token, now = Date.now() }) {
  const tokenHash = hashEmailChangeToken(token);
  if (!tokenHash) return false;
  return revokeEmailChangeTokenByHash(database, { userId, tokenHash, now });
}

export function completeEmailChange(database, token, { now = Date.now(), requestId }) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 100) return null;
  const timestamp = new Date(now).toISOString();
  return database.transaction(() => {
    const row = database.prepare(`
      SELECT changes.id, changes.user_id AS userId, changes.new_email AS newEmail,
        users.email AS currentEmail
      FROM auth_email_change_tokens AS changes
      JOIN users ON users.id = changes.user_id
      WHERE changes.token_hash = ? AND changes.consumed_at IS NULL
        AND changes.expires_at > ? AND users.state = 'active'
    `).get(hashEmailChangeToken(token), timestamp);
    if (!row) return null;
    const occupied = database.prepare('SELECT 1 FROM users WHERE email = ? AND id <> ?').get(row.newEmail, row.userId);
    const consumed = database.prepare(`
      UPDATE auth_email_change_tokens SET consumed_at = ?
      WHERE id = ? AND consumed_at IS NULL AND expires_at > ?
    `).run(timestamp, row.id, timestamp).changes;
    if (consumed !== 1) return null;
    if (occupied) {
      appendSecurityEvent(database, {
        actorUserId: row.userId, eventType: 'auth.email_change_conflict',
        severity: 'warning', requestId, now,
      });
      return null;
    }
    database.prepare(`
      UPDATE users SET email = ?, email_verified_at = ?, email_verification_required = 0, updated_at = ?
      WHERE id = ?
    `).run(row.newEmail, timestamp, timestamp, row.userId);
    database.prepare(`
      UPDATE auth_email_change_tokens SET consumed_at = ?
      WHERE user_id = ? AND consumed_at IS NULL
    `).run(timestamp, row.userId);
    database.prepare(`
      UPDATE auth_security_tokens SET consumed_at = ?
      WHERE user_id = ? AND consumed_at IS NULL
    `).run(timestamp, row.userId);
    appendAudit(database, {
      actorUserId: row.userId,
      action: 'auth.email_changed',
      targetKind: 'user',
      targetId: row.userId,
      reason: 'Adresse de compte modifiée après validation du jeton envoyé à la nouvelle adresse.',
      requestId,
    });
    appendSecurityEvent(database, {
      actorUserId: row.userId, eventType: 'auth.email_changed',
      severity: 'critical', requestId, now,
    });
    return { userId: row.userId, previousEmail: row.currentEmail, email: row.newEmail };
  }).immediate();
}

export function verifyEmailAddress(database, token, { now = Date.now(), requestId }) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 100) return null;
  const timestamp = new Date(now).toISOString();
  return database.transaction(() => {
    const row = database.prepare(`
      SELECT tokens.id, tokens.user_id AS userId, users.email_verified_at AS verifiedAt
      FROM auth_security_tokens AS tokens
      JOIN users ON users.id = tokens.user_id
      WHERE tokens.purpose = 'email_verification' AND tokens.token_hash = ?
        AND tokens.consumed_at IS NULL AND tokens.expires_at > ? AND users.state = 'active'
    `).get(hashSecurityToken('email_verification', token), timestamp);
    if (!row) return null;
    const changed = database.prepare(`
      UPDATE auth_security_tokens SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL
    `).run(timestamp, row.id).changes;
    if (changed !== 1) return null;
    const verifiedAt = row.verifiedAt ?? timestamp;
    database.prepare('UPDATE users SET email_verified_at = ?, email_verification_required = 0, updated_at = ? WHERE id = ?')
      .run(verifiedAt, timestamp, row.userId);
    appendAudit(database, {
      actorUserId: row.userId,
      action: 'auth.email_verified',
      targetKind: 'user',
      targetId: row.userId,
      reason: 'Adresse e-mail confirmée par un jeton à usage unique.',
      requestId,
    });
    return { userId: row.userId, alreadyVerified: Boolean(row.verifiedAt) };
  }).immediate();
}

export async function completePasswordRecovery(database, { token, password, requestId, now = Date.now() }) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 100) return null;
  const tokenRow = database.prepare(`
    SELECT tokens.id, tokens.user_id AS userId, users.email
    FROM auth_security_tokens AS tokens
    JOIN users ON users.id = tokens.user_id
    WHERE tokens.purpose = 'password_recovery' AND tokens.token_hash = ?
      AND tokens.consumed_at IS NULL AND tokens.expires_at > ? AND users.state = 'active'
  `).get(hashSecurityToken('password_recovery', token), new Date(now).toISOString());
  if (!tokenRow) return null;
  if (!validatePassword(password, { email: tokenRow.email })) {
    throw new AuthError('Le nouveau mot de passe doit contenir entre 14 et 128 caractères et ne pas être courant ou dérivé du compte.', 400, 'invalid_password');
  }
  const passwordData = await hashPassword(password, { email: tokenRow.email });
  const timestamp = new Date(now).toISOString();
  const result = database.transaction(() => {
    const current = database.prepare(`
      SELECT id FROM auth_security_tokens
      WHERE id = ? AND consumed_at IS NULL AND expires_at > ?
    `).get(tokenRow.id, timestamp);
    if (!current) return null;
    database.prepare(`
      UPDATE auth_security_tokens SET consumed_at = ?
      WHERE user_id = ? AND purpose = 'password_recovery' AND consumed_at IS NULL
    `).run(timestamp, tokenRow.userId);
    database.prepare(`
      UPDATE users SET password_salt = ?, password_hash = ?, password_n = ?,
        password_r = ?, password_p = ?, updated_at = ? WHERE id = ?
    `).run(passwordData.salt, passwordData.hash, passwordData.n, passwordData.r, passwordData.p, timestamp, tokenRow.userId);
    database.prepare(`UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`)
      .run(timestamp, tokenRow.userId);
    database.prepare(`UPDATE auth_challenges SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL`)
      .run(timestamp, tokenRow.userId);
    database.prepare(`UPDATE auth_email_change_tokens SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL`)
      .run(timestamp, tokenRow.userId);
    appendAudit(database, {
      actorUserId: tokenRow.userId,
      action: 'auth.password_recovered',
      targetKind: 'user',
      targetId: tokenRow.userId,
      reason: 'Mot de passe remplacé par un jeton de récupération à usage unique; sessions révoquées.',
      requestId,
    });
    appendSecurityEvent(database, {
      actorUserId: tokenRow.userId, eventType: 'auth.password_recovered',
      severity: 'critical', requestId, now,
    });
    return { userId: tokenRow.userId, email: tokenRow.email };
  }).immediate();
  return result;
}

export async function createAdminUser(database, { email: rawEmail, password, pseudonym = null }) {
  const email = normalizeEmail(rawEmail);
  if (!email) throw new AuthError('Adresse e-mail invalide.', 400, 'invalid_email');
  if (!validatePassword(password, { email })) throw new AuthError('Le mot de passe doit contenir entre 14 et 128 caractères et ne pas être courant ou dérivé du compte.', 400, 'invalid_password');
  if (pseudonym !== null && (typeof pseudonym !== 'string' || pseudonym.trim().length < 1 || pseudonym.trim().length > 40)) {
    throw new AuthError('Le pseudo doit contenir de 1 à 40 caractères.', 400, 'invalid_pseudonym');
  }
  const passwordData = await hashPassword(password, { email });
  const id = createId();
  const timestamp = nowIso();
  try {
    database.transaction(() => {
      database.prepare(`
        INSERT INTO users (id, email, pseudonym, password_salt, password_hash, password_n, password_r, password_p, role, state, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'admin', 'active', ?, ?)
      `).run(id, email, pseudonym?.trim() || null, passwordData.salt, passwordData.hash, passwordData.n, passwordData.r, passwordData.p, timestamp, timestamp);
      appendAudit(database, {
        actorUserId: id,
        action: 'admin.local_account_created',
        targetKind: 'user',
        targetId: id,
        reason: 'Compte administrateur créé par commande locale explicite; MFA obligatoire à la première connexion.',
        requestId: 'local-admin-cli',
      });
    }).immediate();
  } catch (error) {
    if (error?.code === 'SQLITE_CONSTRAINT_UNIQUE' || String(error?.message).includes('users.email')) {
      throw new AuthError('Un compte utilise déjà cette adresse.', 409, 'registration_conflict');
    }
    throw error;
  }
  return publicUser(database.prepare('SELECT * FROM users WHERE id = ?').get(id));
}
