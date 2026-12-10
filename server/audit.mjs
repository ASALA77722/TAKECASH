import { randomUUID } from 'node:crypto';

export function appendAudit(database, { actorUserId = null, action, targetKind, targetId = null, reason, requestId }) {
  if (!action || !targetKind || !reason || !requestId) throw new TypeError('Audit action, target kind, reason and request id are required.');
  database.prepare(`
    INSERT INTO audit_log (id, actor_user_id, action, target_kind, target_id, reason, request_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(randomUUID(), actorUserId, action, targetKind, targetId, String(reason).slice(0, 240), requestId, new Date().toISOString());
}

export function latestAuditEntries(database, limit = 50) {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  return database.prepare(`
    SELECT audit_log.id, audit_log.actor_user_id AS actorUserId,
      users.pseudonym AS actorPseudonym, audit_log.action,
      audit_log.target_kind AS targetKind, audit_log.target_id AS targetId,
      audit_log.reason, audit_log.request_id AS requestId, audit_log.created_at AS createdAt
    FROM audit_log
    LEFT JOIN users ON users.id = audit_log.actor_user_id
    ORDER BY audit_log.created_at DESC, audit_log.id DESC
    LIMIT ?
  `).all(safeLimit);
}
