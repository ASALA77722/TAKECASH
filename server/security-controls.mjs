import { createHmac, randomUUID } from 'node:crypto';

export function keyedFingerprint(secret, purpose, value) {
  if (typeof value !== 'string' || !value) return null;
  return createHmac('sha256', secret).update(`${purpose}:${value}`, 'utf8').digest('hex');
}

export function appendSecurityEvent(database, {
  actorUserId = null,
  eventType,
  severity = 'info',
  sourceHash = null,
  subjectHash = null,
  userAgentHash = null,
  requestId,
  now = Date.now(),
}) {
  if (!eventType || !requestId) throw new TypeError('Security event type and request id are required.');
  database.prepare(`
    INSERT INTO security_events (
      id, actor_user_id, event_type, severity, source_hash, subject_hash,
      user_agent_hash, request_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    randomUUID(), actorUserId, String(eventType).slice(0, 80), severity,
    sourceHash, subjectHash, userAgentHash, requestId, new Date(now).toISOString(),
  );
}

/**
 * Consume a persistent fixed-window rate limit. The key passed by the caller
 * must already be a keyed fingerprint; raw addresses and identities are never
 * written to SQLite.
 */
export function consumePersistentRateLimit(database, scope, keyHash, {
  limit,
  windowMs,
  now = Date.now(),
} = {}) {
  if (typeof scope !== 'string' || !/^[a-z0-9:_-]{1,40}$/i.test(scope)) throw new TypeError('Invalid rate-limit scope.');
  if (typeof keyHash !== 'string' || !/^[a-f0-9]{64}$/i.test(keyHash)) throw new TypeError('Rate-limit key must be a 32-byte fingerprint.');
  if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(windowMs) || windowMs < 1000 || !Number.isSafeInteger(now)) {
    throw new TypeError('Invalid rate-limit parameters.');
  }

  return database.transaction(() => {
    const timestamp = new Date(now).toISOString();
    database.prepare('DELETE FROM auth_rate_limits WHERE updated_at < ?')
      .run(new Date(now - Math.max(windowMs * 4, 24 * 60 * 60 * 1000)).toISOString());
    const row = database.prepare(`
      SELECT window_started_at AS windowStartedAt, attempts
      FROM auth_rate_limits WHERE scope = ? AND key_hash = ?
    `).get(scope, keyHash);
    const startedAtMs = row ? Date.parse(row.windowStartedAt) : Number.NaN;
    if (!row || !Number.isFinite(startedAtMs) || now >= startedAtMs + windowMs) {
      database.prepare(`
        INSERT INTO auth_rate_limits (scope, key_hash, window_started_at, attempts, updated_at)
        VALUES (?, ?, ?, 1, ?)
        ON CONFLICT(scope, key_hash) DO UPDATE SET
          window_started_at = excluded.window_started_at,
          attempts = 1,
          updated_at = excluded.updated_at
      `).run(scope, keyHash, timestamp, timestamp);
      return { allowed: true, remaining: Math.max(0, limit - 1), retryAfterSeconds: 0 };
    }

    const attempts = row.attempts + 1;
    database.prepare(`
      UPDATE auth_rate_limits SET attempts = ?, updated_at = ?
      WHERE scope = ? AND key_hash = ?
    `).run(attempts, timestamp, scope, keyHash);
    const retryAfterSeconds = Math.max(1, Math.ceil((startedAtMs + windowMs - now) / 1000));
    return {
      allowed: attempts <= limit,
      remaining: Math.max(0, limit - attempts),
      retryAfterSeconds: attempts <= limit ? 0 : retryAfterSeconds,
    };
  }).immediate();
}

export function latestSecurityEvents(database, limit = 100) {
  const safeLimit = Number.isSafeInteger(limit) ? Math.max(1, Math.min(200, limit)) : 100;
  return database.prepare(`
    SELECT events.id, events.actor_user_id AS actorUserId,
      users.pseudonym AS actorPseudonym, events.event_type AS eventType,
      events.severity, events.source_hash AS sourceHash,
      events.subject_hash AS subjectHash, events.user_agent_hash AS userAgentHash,
      events.request_id AS requestId, events.created_at AS createdAt
    FROM security_events AS events
    LEFT JOIN users ON users.id = events.actor_user_id
    ORDER BY events.created_at DESC, events.id DESC
    LIMIT ?
  `).all(safeLimit);
}
