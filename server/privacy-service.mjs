import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { appendAudit } from './audit.mjs';

function privacyError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function requiredText(value, min, max, label) {
  if (typeof value !== 'string') throw privacyError('INVALID_PRIVACY_REQUEST', `${label} est requis.`);
  const normalized = value.trim();
  if (normalized.length < min || normalized.length > max || /[\u0000-\u001f\u007f]/.test(normalized)) {
    throw privacyError('INVALID_PRIVACY_REQUEST', `${label} doit contenir entre ${min} et ${max} caractères sans caractère de contrôle.`);
  }
  return normalized;
}

function requireAdmin(database, userId) {
  const user = database.prepare("SELECT id FROM users WHERE id = ? AND role = 'admin' AND state = 'active'").get(userId);
  if (!user) throw privacyError('ADMIN_REQUIRED', 'Un administrateur actif est requis.');
}

function requestImpact(database, userId) {
  const ranking = database.prepare(`
    SELECT COUNT(DISTINCT contests.id) AS activeRankingCycles
    FROM contest_participants AS participants
    JOIN leaderboard_contests AS contests ON contests.id = participants.contest_id
    WHERE participants.user_id = ? AND participants.validated_video_ads > 0
      AND contests.phase IN ('active', 'provisional')
  `).get(userId);
  const disputes = database.prepare(`
    SELECT COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN state IN ('open', 'investigating') THEN 1 ELSE 0 END), 0) AS unresolved
    FROM contest_disputes WHERE user_id = ?
  `).get(userId);
  const payouts = database.prepare(`
    SELECT COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN state NOT IN ('paid') THEN 1 ELSE 0 END), 0) AS unsettledCount,
      COALESCE(SUM(CASE WHEN state NOT IN ('paid') THEN amount_cents ELSE 0 END), 0) AS unsettledCents,
      COALESCE(SUM(CASE WHEN state = 'paid' THEN amount_cents ELSE 0 END), 0) AS paidCents
    FROM contest_payouts WHERE user_id = ?
  `).get(userId);
  const retained = database.prepare(`
    SELECT
      (SELECT COUNT(*) FROM video_ad_revenue_entries AS entries
       JOIN video_ad_attempts AS attempts ON attempts.id = entries.attempt_id
       WHERE attempts.user_id = ?) AS revenueEntryCount,
      (SELECT COUNT(*) FROM contest_payout_history AS history
       JOIN contest_payouts AS payouts ON payouts.id = history.payout_id
       WHERE payouts.user_id = ?) AS payoutHistoryCount,
      (SELECT COUNT(*) FROM audit_log WHERE actor_user_id = ? OR (target_kind = 'user' AND target_id = ?)) AS auditRecordCount,
      (SELECT COUNT(*) FROM leaderboard_snapshot_rows AS rows
       JOIN leaderboard_snapshots AS snapshots ON snapshots.id = rows.snapshot_id
       WHERE rows.user_id = ?) AS rankingSnapshotRows
  `).get(userId, userId, userId, userId, userId);
  return {
    activeRankingCycles: ranking.activeRankingCycles,
    totalDisputes: disputes.total,
    unresolvedDisputes: disputes.unresolved,
    payoutCount: payouts.total,
    unsettledPayoutCount: payouts.unsettledCount,
    unsettledPayoutCents: payouts.unsettledCents,
    previouslyPaidPayoutCents: payouts.paidCents,
    retainedRevenueEntryCount: retained.revenueEntryCount,
    retainedPayoutHistoryCount: retained.payoutHistoryCount,
    retainedAuditRecordCount: retained.auditRecordCount,
    rankingSnapshotRows: retained.rankingSnapshotRows,
  };
}

function deletionRequestEvents(database, requestIds) {
  if (!requestIds.length) return new Map();
  const placeholders = requestIds.map(() => '?').join(',');
  const rows = database.prepare(`
    SELECT deletion_request_id AS requestId, action, reason, created_at AS createdAt
    FROM user_deletion_request_events
    WHERE deletion_request_id IN (${placeholders})
    ORDER BY created_at ASC, id ASC
  `).all(...requestIds);
  const events = new Map();
  for (const row of rows) {
    if (!events.has(row.requestId)) events.set(row.requestId, []);
    events.get(row.requestId).push({ action: row.action, reason: row.reason, createdAt: row.createdAt });
  }
  return events;
}

export function getOwnDeletionRequests(database, userId) {
  const user = database.prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!user) throw privacyError('PRIVACY_ACCOUNT_NOT_FOUND', 'Compte introuvable.');
  const requests = database.prepare(`
    SELECT id, status, submitted_at AS submittedAt, updated_at AS updatedAt
    FROM user_deletion_requests WHERE user_id = ?
    ORDER BY submitted_at DESC, id DESC LIMIT 50
  `).all(userId);
  const events = deletionRequestEvents(database, requests.map((request) => request.id));
  return {
    requests: requests.map((request) => ({ ...request, events: events.get(request.id) ?? [] })),
  };
}

export function createAccountDeletionRequest(database, { userId, requestId, now = Date.now() }) {
  if (typeof userId !== 'string' || !userId.trim()) throw privacyError('PRIVACY_ACCOUNT_NOT_FOUND', 'Compte introuvable.');
  const submittedAt = new Date(now).toISOString();
  return database.transaction(() => {
    const user = database.prepare("SELECT id, role, state FROM users WHERE id = ?").get(userId);
    if (!user) throw privacyError('PRIVACY_ACCOUNT_NOT_FOUND', 'Compte introuvable.');
    if (user.role !== 'member' || user.state !== 'active') {
      throw privacyError('PRIVACY_REQUEST_NOT_ELIGIBLE', 'Seul un compte membre actif peut déposer une demande de clôture. Un administrateur doit passer par la procédure de gouvernance.');
    }
    const active = database.prepare(`
      SELECT id, status, submitted_at AS submittedAt, updated_at AS updatedAt
      FROM user_deletion_requests
      WHERE user_id = ? AND status IN ('pending', 'in_review', 'approved')
      ORDER BY submitted_at DESC LIMIT 1
    `).get(userId);
    if (active) return { ...active, created: false };

    const id = randomUUID();
    database.prepare(`
      INSERT INTO user_deletion_requests (id, user_id, status, submitted_at, updated_at)
      VALUES (?, ?, 'pending', ?, ?)
    `).run(id, userId, submittedAt, submittedAt);
    database.prepare(`
      INSERT INTO user_deletion_request_events (
        id, deletion_request_id, actor_user_id, action, reason, created_at
      ) VALUES (?, ?, ?, 'submitted', 'Demande de clôture et examen des données envoyée par le membre.', ?)
    `).run(randomUUID(), id, userId, submittedAt);
    appendAudit(database, {
      actorUserId: userId, action: 'privacy.account_closure_requested',
      targetKind: 'user_deletion_request', targetId: id,
      reason: 'Le membre a demandé la clôture de son compte et l’examen des données associées.',
      requestId,
    });
    return { id, status: 'pending', submittedAt, updatedAt: submittedAt, created: true };
  }).immediate();
}

export function withdrawAccountDeletionRequest(database, { userId, deletionRequestId, requestId, now = Date.now() }) {
  const timestamp = new Date(now).toISOString();
  return database.transaction(() => {
    const request = database.prepare(`
      SELECT id, status FROM user_deletion_requests WHERE id = ? AND user_id = ?
    `).get(deletionRequestId, userId);
    if (!request) throw privacyError('DELETION_REQUEST_NOT_FOUND', 'Demande de clôture introuvable pour ce compte.');
    if (request.status === 'withdrawn') return { id: request.id, status: request.status, created: false };
    if (!['pending', 'in_review'].includes(request.status)) {
      throw privacyError('DELETION_REQUEST_INVALID_STATE', 'Une demande déjà approuvée ou terminée ne peut plus être retirée dans l’application. Contacte le support indiqué dans les informations de confidentialité.');
    }
    database.prepare(`UPDATE user_deletion_requests SET status = 'withdrawn', updated_at = ? WHERE id = ?`)
      .run(timestamp, request.id);
    database.prepare(`
      INSERT INTO user_deletion_request_events (
        id, deletion_request_id, actor_user_id, action, reason, created_at
      ) VALUES (?, ?, ?, 'withdrawn', 'Le membre a retiré sa demande avant la clôture du compte.', ?)
    `).run(randomUUID(), request.id, userId, timestamp);
    appendAudit(database, {
      actorUserId: userId, action: 'privacy.account_closure_request_withdrawn',
      targetKind: 'user_deletion_request', targetId: request.id,
      reason: 'Le membre a retiré sa demande avant la clôture du compte.', requestId,
    });
    return { id: request.id, status: 'withdrawn', created: true };
  }).immediate();
}

export function reviewAccountDeletionRequest(database, {
  deletionRequestId, decision, reason, reviewerUserId, requestId, now = Date.now(),
}) {
  deletionRequestId = requiredText(deletionRequestId, 1, 200, 'L’identifiant de demande');
  reviewerUserId = requiredText(reviewerUserId, 1, 200, 'L’identifiant de l’administrateur');
  const reviewReason = requiredText(reason, 8, 240, 'Le motif de décision');
  if (!['in_review', 'approved', 'rejected'].includes(decision)) {
    throw privacyError('INVALID_PRIVACY_DECISION', 'La décision doit être in_review, approved ou rejected.');
  }
  const timestamp = new Date(now).toISOString();
  return database.transaction(() => {
    requireAdmin(database, reviewerUserId);
    const request = database.prepare(`
      SELECT requests.id, requests.user_id AS userId, requests.status,
        users.role AS userRole, users.state AS userState
      FROM user_deletion_requests AS requests
      JOIN users ON users.id = requests.user_id
      WHERE requests.id = ?
    `).get(deletionRequestId);
    if (!request) throw privacyError('DELETION_REQUEST_NOT_FOUND', 'Demande de clôture introuvable.');
    if (request.userId === reviewerUserId) {
      throw privacyError('PRIVACY_INDEPENDENT_REVIEW_REQUIRED', 'Le membre concerné ne peut pas statuer sur sa propre demande.');
    }
    if (request.status === decision) return { id: request.id, status: decision, created: false };
    const allowed = decision === 'in_review'
      ? request.status === 'pending'
      : ['pending', 'in_review'].includes(request.status);
    if (!allowed || request.userRole !== 'member' || request.userState !== 'active') {
      throw privacyError('DELETION_REQUEST_INVALID_STATE', 'La demande ou le compte n’est plus dans un état révisable.');
    }

    database.prepare('UPDATE user_deletion_requests SET status = ?, updated_at = ? WHERE id = ?')
      .run(decision, timestamp, request.id);
    const action = decision === 'in_review' ? 'review_started' : decision;
    database.prepare(`
      INSERT INTO user_deletion_request_events (
        id, deletion_request_id, actor_user_id, action, reason, created_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(randomUUID(), request.id, reviewerUserId, action, reviewReason, timestamp);
    appendAudit(database, {
      actorUserId: reviewerUserId, action: `privacy.account_closure_${decision}`,
      targetKind: 'user_deletion_request', targetId: request.id,
      reason: reviewReason, requestId,
    });
    return { id: request.id, status: decision, created: true, impact: requestImpact(database, request.userId) };
  }).immediate();
}

export function completeAccountDeletionRequest(database, {
  deletionRequestId, acknowledgeRetainedRecords, reason, reviewerUserId, requestId, now = Date.now(),
}) {
  deletionRequestId = requiredText(deletionRequestId, 1, 200, 'L’identifiant de demande');
  reviewerUserId = requiredText(reviewerUserId, 1, 200, 'L’identifiant de l’administrateur');
  const completionReason = requiredText(reason, 8, 240, 'Le motif de clôture');
  if (acknowledgeRetainedRecords !== true) {
    throw privacyError('DATA_ERASURE_ACK_REQUIRED', 'Confirme explicitement le maintien des écritures de classement, contestation, audit et comptabilité avant de clôturer le compte.');
  }
  const timestamp = new Date(now).toISOString();
  return database.transaction(() => {
    requireAdmin(database, reviewerUserId);
    const request = database.prepare(`
      SELECT requests.id, requests.user_id AS userId, requests.status,
        users.role AS userRole, users.state AS userState
      FROM user_deletion_requests AS requests
      JOIN users ON users.id = requests.user_id
      WHERE requests.id = ?
    `).get(deletionRequestId);
    if (!request) throw privacyError('DELETION_REQUEST_NOT_FOUND', 'Demande de clôture introuvable.');
    if (request.userId === reviewerUserId) {
      throw privacyError('PRIVACY_INDEPENDENT_REVIEW_REQUIRED', 'Un administrateur ne peut pas clôturer sa propre demande.');
    }
    if (request.status !== 'approved' || request.userRole !== 'member' || request.userState !== 'active') {
      throw privacyError('DELETION_REQUEST_INVALID_STATE', 'Seule une demande approuvée concernant un compte membre actif peut être clôturée.');
    }
    const approval = database.prepare(`
      SELECT actor_user_id AS actorUserId FROM user_deletion_request_events
      WHERE deletion_request_id = ? AND action = 'approved'
      ORDER BY created_at DESC, id DESC LIMIT 1
    `).get(request.id);
    if (!approval || !approval.actorUserId || approval.actorUserId === reviewerUserId) {
      throw privacyError('PRIVACY_INDEPENDENT_REVIEW_REQUIRED', 'La clôture doit être exécutée par un administrateur différent de celui qui a approuvé la demande.');
    }

    const impact = requestImpact(database, request.userId);
    const user = database.prepare('SELECT id FROM users WHERE id = ?').get(request.userId);
    const anonymizedEmail = `closed-${createHash('sha256').update(user.id).digest('hex').slice(0, 32)}@takecash.invalid`;
    const newSalt = randomBytes(16);
    const newHash = randomBytes(32);
    database.prepare(`
      UPDATE users SET email = ?, pseudonym = NULL, password_salt = ?, password_hash = ?,
        role = 'member', state = 'closed', email_verified_at = NULL,
        email_verification_required = 1, updated_at = ?
      WHERE id = ? AND role = 'member' AND state = 'active'
    `).run(anonymizedEmail, newSalt, newHash, timestamp, request.userId);
    database.prepare(`
      UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, ?)
      WHERE user_id = ?
    `).run(timestamp, request.userId);
    database.prepare(`
      UPDATE auth_security_tokens SET consumed_at = COALESCE(consumed_at, ?)
      WHERE user_id = ?
    `).run(timestamp, request.userId);
    database.prepare(`
      UPDATE auth_email_change_tokens
      SET new_email = ?, consumed_at = COALESCE(consumed_at, ?)
      WHERE user_id = ?
    `).run(anonymizedEmail, timestamp, request.userId);

    database.prepare(`UPDATE user_deletion_requests SET status = 'completed', updated_at = ? WHERE id = ?`)
      .run(timestamp, request.id);
    database.prepare(`
      INSERT INTO user_deletion_request_events (
        id, deletion_request_id, actor_user_id, action, reason, created_at
      ) VALUES (?, ?, ?, 'completed', ?, ?)
    `).run(randomUUID(), request.id, reviewerUserId, completionReason, timestamp);
    appendAudit(database, {
      actorUserId: reviewerUserId, action: 'privacy.account_closed_identifiers_masked',
      targetKind: 'user_deletion_request', targetId: request.id,
      reason: `${completionReason} Accès révoqué; événements de classement, contestation, audit et comptabilité conservés pour examen des obligations de conservation.`,
      requestId,
    });
    return {
      id: request.id,
      status: 'completed',
      closedUserId: request.userId,
      completedAt: timestamp,
      impact,
      retainedRecords: true,
      publicRankingPositionPreserved: true,
      automaticDeletionPerformed: false,
      notice: 'Accès fermé et identifiants directs du profil masqués. Les écritures de classement, contestation, récompense, audit et comptabilité ne sont pas supprimées; toute durée de conservation reste à valider par le responsable et un conseil compétent.',
    };
  }).immediate();
}

export function getAdminDeletionRequests(database, limit = 100) {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 100)));
  const requests = database.prepare(`
    SELECT requests.id, requests.user_id AS userId, users.pseudonym,
      users.state AS accountState, requests.status,
      requests.submitted_at AS submittedAt, requests.updated_at AS updatedAt
    FROM user_deletion_requests AS requests
    JOIN users ON users.id = requests.user_id
    ORDER BY CASE requests.status
      WHEN 'pending' THEN 0 WHEN 'in_review' THEN 1 WHEN 'approved' THEN 2
      WHEN 'rejected' THEN 3 WHEN 'completed' THEN 4 ELSE 5 END,
      requests.submitted_at DESC, requests.id DESC
    LIMIT ?
  `).all(safeLimit);
  return {
    requests: requests.map((request) => ({
      ...request,
      impact: requestImpact(database, request.userId),
      events: deletionRequestEvents(database, [request.id]).get(request.id) ?? [],
    })),
  };
}

/**
 * Returns only account-linked rows for the authenticated subject. Secrets,
 * password material, session/token hashes, provider payloads and other users'
 * information are deliberately excluded.
 */
export function exportOwnAccountData(database, userId, now = Date.now()) {
  const account = database.prepare(`
    SELECT id, email, pseudonym, role, state, created_at AS createdAt,
      updated_at AS updatedAt, email_verified_at AS emailVerifiedAt,
      email_verification_required AS emailVerificationRequired
    FROM users WHERE id = ? AND state = 'active'
  `).get(userId);
  if (!account) throw privacyError('PRIVACY_ACCOUNT_NOT_FOUND', 'Compte actif introuvable.');

  const sessions = database.prepare(`
    SELECT id, created_at AS createdAt, last_seen_at AS lastSeenAt,
      expires_at AS expiresAt, revoked_at AS revokedAt
    FROM auth_sessions WHERE user_id = ? ORDER BY created_at DESC
  `).all(userId);
  const securityTokens = database.prepare(`
    SELECT purpose, created_at AS createdAt, expires_at AS expiresAt, consumed_at AS consumedAt
    FROM auth_security_tokens WHERE user_id = ? ORDER BY created_at DESC
  `).all(userId);
  const emailChanges = database.prepare(`
    SELECT new_email AS newEmail, created_at AS createdAt,
      expires_at AS expiresAt, consumed_at AS consumedAt
    FROM auth_email_change_tokens WHERE user_id = ? ORDER BY created_at DESC
  `).all(userId);
  const ranking = database.prepare(`
    SELECT contests.cycle_number AS cycleNumber, contests.phase,
      participants.validated_video_ads AS validatedVideos,
      participants.last_counted_at AS lastCountedAt
    FROM contest_participants AS participants
    JOIN leaderboard_contests AS contests ON contests.id = participants.contest_id
    WHERE participants.user_id = ? ORDER BY contests.cycle_number DESC
  `).all(userId);
  const videoAttempts = database.prepare(`
    SELECT attempts.id, contests.cycle_number AS cycleNumber, attempts.state,
      attempts.started_at AS startedAt, attempts.completed_at AS completedAt,
      attempts.validated_at AS validatedAt, attempts.rejected_at AS rejectedAt,
      attempts.cancelled_at AS cancelledAt, attempts.rejection_code AS rejectionCode,
      attempts.updated_at AS updatedAt,
      CASE WHEN attempts.counted_event_id IS NOT NULL AND (
        EXISTS (SELECT 1 FROM contest_counter_adjustments WHERE source_event_id = attempts.counted_event_id)
        OR EXISTS (SELECT 1 FROM contest_ad_event_reversals WHERE source_event_id = attempts.counted_event_id)
      ) THEN 1 ELSE 0 END AS corrected
    FROM video_ad_attempts AS attempts
    LEFT JOIN leaderboard_contests AS contests ON contests.id = attempts.contest_id
    WHERE attempts.user_id = ? ORDER BY attempts.started_at DESC, attempts.id DESC
  `).all(userId);
  const revenueEntries = database.prepare(`
    SELECT entries.id, contests.cycle_number AS cycleNumber,
      entries.stage, entries.entry_type AS entryType,
      entries.amount_minor_units AS amountMinorUnits,
      entries.currency_code AS currencyCode, entries.external_reference AS externalReference,
      entries.source_entry_id AS sourceEntryId, entries.reason,
      entries.recorded_at AS recordedAt, entries.effective_at AS effectiveAt
    FROM video_ad_revenue_entries AS entries
    JOIN video_ad_attempts AS attempts ON attempts.id = entries.attempt_id
    LEFT JOIN leaderboard_contests AS contests ON contests.id = attempts.contest_id
    WHERE attempts.user_id = ? ORDER BY entries.recorded_at DESC, entries.id DESC
  `).all(userId);
  const disputes = database.prepare(`
    SELECT disputes.public_reference AS reference, contests.cycle_number AS cycleNumber,
      disputes.category, disputes.message, disputes.state,
      disputes.resolution, disputes.created_at AS createdAt,
      disputes.resolved_at AS resolvedAt
    FROM contest_disputes AS disputes
    JOIN leaderboard_contests AS contests ON contests.id = disputes.contest_id
    WHERE disputes.user_id = ? ORDER BY disputes.created_at DESC, disputes.id DESC
  `).all(userId);
  const payouts = database.prepare(`
    SELECT contests.cycle_number AS cycleNumber, payouts.position,
      payouts.amount_cents AS amountCents, payouts.state, payouts.reason,
      payouts.provider_reference AS providerReference,
      payouts.payment_confirmed_at AS paymentConfirmedAt,
      payouts.created_at AS createdAt, payouts.updated_at AS updatedAt
    FROM contest_payouts AS payouts
    JOIN leaderboard_contests AS contests ON contests.id = payouts.contest_id
    WHERE payouts.user_id = ? ORDER BY contests.cycle_number DESC, payouts.position ASC
  `).all(userId);
  const payoutHistory = database.prepare(`
    SELECT contests.cycle_number AS cycleNumber, history.from_state AS fromState,
      history.to_state AS toState, history.amount_cents AS amountCents,
      history.reason, history.occurred_at AS occurredAt
    FROM contest_payout_history AS history
    JOIN contest_payouts AS payouts ON payouts.id = history.payout_id
    JOIN leaderboard_contests AS contests ON contests.id = history.contest_id
    WHERE payouts.user_id = ? ORDER BY history.occurred_at DESC, history.id DESC
  `).all(userId);
  const rankingSnapshots = database.prepare(`
    SELECT contests.cycle_number AS cycleNumber, snapshots.kind,
      snapshots.revision, snapshots.generated_at AS generatedAt,
      rows.position, rows.pseudonym_snapshot AS pseudonym,
      rows.validated_video_ads AS validatedVideos, rows.prize_cents AS prizeCents
    FROM leaderboard_snapshot_rows AS rows
    JOIN leaderboard_snapshots AS snapshots ON snapshots.id = rows.snapshot_id
    JOIN leaderboard_contests AS contests ON contests.id = snapshots.contest_id
    WHERE rows.user_id = ? ORDER BY contests.cycle_number DESC, snapshots.kind, snapshots.revision DESC
  `).all(userId);
  const adjustments = database.prepare(`
    SELECT contests.cycle_number AS cycleNumber, adjustments.delta_video_ads AS deltaVideos,
      adjustments.reason, adjustments.created_at AS createdAt
    FROM contest_counter_adjustments AS adjustments
    JOIN leaderboard_contests AS contests ON contests.id = adjustments.contest_id
    WHERE adjustments.user_id = ? ORDER BY adjustments.created_at DESC, adjustments.id DESC
  `).all(userId);
  const eventReversals = database.prepare(`
    SELECT contests.cycle_number AS cycleNumber, reversals.reason,
      reversals.created_at AS createdAt
    FROM contest_ad_event_reversals AS reversals
    JOIN leaderboard_contests AS contests ON contests.id = reversals.contest_id
    WHERE reversals.user_id = ? ORDER BY reversals.created_at DESC, reversals.id DESC
  `).all(userId);
  const securityEvents = database.prepare(`
    SELECT event_type AS eventType, severity, request_id AS requestId, created_at AS createdAt
    FROM security_events WHERE actor_user_id = ? ORDER BY created_at DESC, id DESC
  `).all(userId);
  const ownAuditEvents = database.prepare(`
    SELECT action, target_kind AS targetKind, created_at AS createdAt
    FROM audit_log WHERE actor_user_id = ? AND target_kind = 'user' AND target_id = ?
    ORDER BY created_at DESC, id DESC
  `).all(userId, userId);
  const deletion = getOwnDeletionRequests(database, userId);

  return {
    export: {
      format: 'takecash-account-export-v1',
      generatedAt: new Date(now).toISOString(),
      scope: 'Authenticated account only; no rows for other members are included.',
      exclusions: [
        'Passwords, password hashes and salts',
        'Session cookies, bearer tokens, token hashes and MFA secrets/codes',
        'Raw provider callbacks, IP addresses, user-agent hashes and other members’ records',
        'Email-delivery telemetry keyed only by a non-reversible recipient fingerprint',
      ],
    },
    account,
    sessions,
    accountSecurityTokens: securityTokens,
    emailChangeRequests: emailChanges,
    contestParticipation: ranking,
    videoAttempts,
    videoRevenueEntries: revenueEntries,
    contestDisputes: disputes,
    rewards: payouts,
    rewardHistory: payoutHistory,
    rankingSnapshots,
    videoCounterAdjustments: adjustments,
    providerEventReversals: eventReversals,
    securityEvents,
    accountAuditEvents: ownAuditEvents,
    deletionRequests: deletion.requests,
  };
}
