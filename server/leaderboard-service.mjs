import { createHash, randomUUID } from 'node:crypto';
import { appendAudit } from './audit.mjs';
import {
  getVerifiedFundingSummary,
  planVerifiedCycleFunding,
  reserveVerifiedCycleFunding,
} from './financial-service.mjs';
import { canTransitionVideoAdState, validateVerifiedVideoAdEvent } from './video-ad-event-contract.mjs';

export const LEADERBOARD_GOAL_ADS = 1_500_000;
export const REVIEW_WINDOW_MS = 24 * 60 * 60 * 1000;
export const PRIZE_BUDGET_CENTS = 346_500;
export const TOP_RANK_COUNT = 100;

const PRIZE_TIERS = [
  { first: 1, last: 1, cents: 105_000 },
  { first: 2, last: 2, cents: 52_500 },
  { first: 3, last: 3, cents: 28_000 },
  { first: 4, last: 10, cents: 7_000 },
  { first: 11, last: 20, cents: 3_500 },
  { first: 21, last: 50, cents: 1_400 },
  { first: 51, last: 100, cents: 700 },
];

export function getPrizeForRank(rank) {
  if (!Number.isSafeInteger(rank) || rank < 1 || rank > TOP_RANK_COUNT) return 0;
  return PRIZE_TIERS.find((tier) => rank >= tier.first && rank <= tier.last)?.cents ?? 0;
}

function iso(value) {
  return new Date(value).toISOString();
}

function parseReviewEndsAt(value) {
  if (typeof value !== 'string' || value.trim().length === 0) return Number.NaN;
  return Date.parse(value);
}

function administratorHandledContestDispute(database, contestId, reviewerUserId) {
  if (typeof reviewerUserId !== 'string' || !reviewerUserId) return false;
  // Disputes are linked to a contest, not a specific snapshot revision. Apply
  // the stricter contest-wide rule: any recorded handler of any dispute in the
  // contest is excluded from approving every provisional snapshot revision.
  return Boolean(database.prepare(`
    SELECT 1
    FROM contest_disputes AS disputes
    WHERE disputes.contest_id = ?
      AND (
        disputes.assigned_to_user_id = ?
        OR EXISTS (
          SELECT 1 FROM audit_log AS audit
          WHERE audit.target_kind = 'dispute'
            AND audit.target_id = disputes.id
            AND audit.actor_user_id = ?
            AND audit.action IN (
              'contest.dispute_investigating',
              'contest.dispute_resolved',
              'contest.dispute_rejected'
            )
        )
      )
    LIMIT 1
  `).get(contestId, reviewerUserId, reviewerUserId));
}

function safePseudonym(row, position = null) {
  if (row?.state === 'closed' || row?.userState === 'closed') return 'Compte fermé';
  const pseudonym = typeof row?.pseudonym === 'string' ? row.pseudonym.trim() : '';
  if (pseudonym) return pseudonym;
  return Number.isSafeInteger(position) && position > 0
    ? `Participant ${String(position).padStart(2, '0')}`
    : 'Membre sans pseudo';
}

function publicPseudonym(value, position, accountClosed = false) {
  if (accountClosed) return 'Compte fermé';
  const pseudonym = typeof value === 'string' ? value.trim() : '';
  // Older snapshots stored the first six characters of a member ID when no
  // pseudonym was set. Redact that legacy fallback at the public API boundary.
  return !pseudonym || /^Membre-[0-9a-f]{6}$/i.test(pseudonym)
    ? `Participant ${String(position).padStart(2, '0')}`
    : pseudonym;
}

function orderedParticipants(database, contestId) {
  return database.prepare(`
    SELECT participants.user_id, participants.validated_video_ads, participants.last_counted_at,
      users.pseudonym, users.state
    FROM contest_participants AS participants
    JOIN users ON users.id = participants.user_id
    WHERE participants.contest_id = ? AND participants.validated_video_ads > 0
    ORDER BY participants.validated_video_ads DESC,
      participants.last_counted_at ASC, participants.user_id ASC
    LIMIT ?
  `).all(contestId, TOP_RANK_COUNT);
}

function insertSnapshot(database, contest, kind, revision, actorUserId = null) {
  const snapshotId = randomUUID();
  const previous = revision > 1
    ? database.prepare('SELECT id FROM leaderboard_snapshots WHERE contest_id = ? AND kind = ? AND revision = ?').get(contest.id, kind, revision - 1)
    : null;
  const generatedAt = new Date().toISOString();
  database.prepare(`
    INSERT INTO leaderboard_snapshots (id, contest_id, kind, revision, supersedes_snapshot_id, generated_at, generated_by_user_id, rules_version)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'leaderboard-v1')
  `).run(snapshotId, contest.id, kind, revision, previous?.id ?? null, generatedAt, actorUserId);

  const rows = orderedParticipants(database, contest.id);
  const insertRow = database.prepare(`
    INSERT INTO leaderboard_snapshot_rows
      (snapshot_id, user_id, position, pseudonym_snapshot, validated_video_ads, prize_cents, tie_break_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  rows.forEach((row, index) => {
    const position = index + 1;
    insertRow.run(snapshotId, row.user_id, position, safePseudonym(row, position), row.validated_video_ads, getPrizeForRank(position), row.last_counted_at);
  });
  return { id: snapshotId, rows };
}

function insertFinalSnapshotFromApprovedProvisional(database, contest, revision, provisionalSnapshotId) {
  const snapshotId = randomUUID();
  const previous = revision > 1
    ? database.prepare('SELECT id FROM leaderboard_snapshots WHERE contest_id = ? AND kind = \'final\' AND revision = ?')
      .get(contest.id, revision - 1)
    : null;
  database.prepare(`
    INSERT INTO leaderboard_snapshots (
      id, contest_id, kind, revision, supersedes_snapshot_id,
      generated_at, generated_by_user_id, rules_version
    ) VALUES (?, ?, 'final', ?, ?, ?, NULL, 'leaderboard-v1')
  `).run(snapshotId, contest.id, revision, previous?.id ?? null, new Date().toISOString());

  const rows = database.prepare(`
    SELECT user_id, position, pseudonym_snapshot, validated_video_ads, prize_cents, tie_break_at
    FROM leaderboard_snapshot_rows
    WHERE snapshot_id = ?
    ORDER BY position ASC
  `).all(provisionalSnapshotId);
  const insertRow = database.prepare(`
    INSERT INTO leaderboard_snapshot_rows (
      snapshot_id, user_id, position, pseudonym_snapshot,
      validated_video_ads, prize_cents, tie_break_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  rows.forEach((row) => insertRow.run(
    snapshotId, row.user_id, row.position, row.pseudonym_snapshot,
    row.validated_video_ads, row.prize_cents, row.tie_break_at,
  ));
  return { id: snapshotId, rows };
}

function contestView(row) {
  if (!row) return null;
  return {
    id: row.id,
    cycleNumber: row.cycle_number,
    goalAds: row.target_video_ads,
    validatedAds: row.validated_video_ads,
    phase: row.phase,
    startedAt: row.started_at,
    targetReachedAt: row.target_reached_at,
    reviewEndsAt: row.review_ends_at,
    finalizedAt: row.finalized_at,
  };
}

function currentContestRow(database) {
  return database.prepare(`
    SELECT * FROM leaderboard_contests
    WHERE phase IN ('active', 'provisional')
    ORDER BY cycle_number DESC LIMIT 1
  `).get();
}

export function startInitialContest(database, actorUserId, requestId) {
  const outcome = database.transaction(() => {
    if (currentContestRow(database)) {
      const error = new Error('Un cycle est déjà actif ou en revue; aucun nouveau cycle ne peut être ouvert.');
      error.code = 'CONTEST_EXISTS';
      throw error;
    }
    if (actorUserId) {
      const actor = database.prepare("SELECT id FROM users WHERE id = ? AND role = 'admin' AND state = 'active'").get(actorUserId);
      if (!actor) {
        const error = new Error('Un administrateur actif est requis pour ouvrir manuellement un cycle.');
        error.code = 'ADMIN_REQUIRED';
        throw error;
      }
    }
    const previous = database.prepare(`
      SELECT id, cycle_number AS cycleNumber, phase
      FROM leaderboard_contests ORDER BY cycle_number DESC LIMIT 1
    `).get();
    if (previous && previous.phase !== 'finalized') {
      const error = new Error('Le cycle précédent n’est pas finalisé; aucun nouveau cycle ne peut être ouvert.');
      error.code = 'CONTEST_EXISTS';
      throw error;
    }
    const cycleNumber = previous ? previous.cycleNumber + 1 : 1;
    const fundingPlan = planVerifiedCycleFunding(database, PRIZE_BUDGET_CENTS);
    if (!fundingPlan.sufficient) {
      const message = `Démarrage refusé pour le cycle #${cycleNumber} : ${PRIZE_BUDGET_CENTS} centimes EUR encaissés, rapprochés, prouvés, approuvés indépendamment et disponibles sont requis; ${fundingPlan.availableCents} centimes sont disponibles.`;
      appendAudit(database, {
        actorUserId: actorUserId ?? null,
        action: previous ? 'contest.manual_cycle_start_blocked_funding' : 'contest.initial_cycle_start_blocked_funding',
        targetKind: 'contest_cycle_start', targetId: previous?.id ?? null,
        reason: `${message} Aucun nouveau cycle ni aucune récompense n’a été créé.`,
        requestId,
      });
      return { blocked: true, cycleNumber, availableCents: fundingPlan.availableCents, message };
    }

    const timestamp = new Date().toISOString();
    const id = randomUUID();
    database.prepare(`
      INSERT INTO leaderboard_contests (id, cycle_number, target_video_ads, validated_video_ads, phase, started_at, created_at)
      VALUES (?, ?, ?, 0, 'active', ?, ?)
    `).run(id, cycleNumber, LEADERBOARD_GOAL_ADS, timestamp, timestamp);
    database.prepare(`
      INSERT INTO contest_funding (contest_id, budget_required_cents, funds_verified_cents, funds_available_cents, funds_reserved_cents, updated_at)
      VALUES (?, ?, 0, 0, 0, ?)
    `).run(id, PRIZE_BUDGET_CENTS, timestamp);
    reserveVerifiedCycleFunding(database, { contestId: id, actorUserId: actorUserId ?? null, requestId, now: Date.now() });
    appendAudit(database, {
      actorUserId: actorUserId ?? null,
      action: cycleNumber === 1 ? 'contest.initial_cycle_started' : 'contest.cycle_started_manually',
      targetKind: 'contest',
      targetId: id,
      reason: `Cycle #${cycleNumber} ouvert après réservation atomique de ${PRIZE_BUDGET_CENTS} centimes depuis le pool global vérifié. Aucun compteur initial ni événement simulé.`,
      requestId,
    });
    return { contest: database.prepare('SELECT * FROM leaderboard_contests WHERE id = ?').get(id) };
  }).immediate();

  if (outcome.blocked) {
    const error = new Error(outcome.message);
    error.code = 'INSUFFICIENT_VERIFIED_FUNDS';
    error.availableCents = outcome.availableCents;
    error.requiredCents = PRIZE_BUDGET_CENTS;
    throw error;
  }
  return contestView(outcome.contest);
}

/**
 * Internal persistence boundary for a future provider adapter. It is deliberately
 * not exposed as an HTTP route. Its input is a provider-neutral event envelope;
 * a real adapter must verify the provider's signature and replay rules first.
 */
export function recordProviderVideoLifecycleEvent(database, event, { requestId = 'internal-video-adapter', now = Date.now() } = {}) {
  const validation = validateVerifiedVideoAdEvent(event, now);
  if (!validation.ok) return { accepted: false, reason: validation.reason };
  const normalized = validation.event;
  const provider = database.prepare(`
    SELECT id, state, rewarded_traffic_authorized_at, cash_rewards_authorized_at
    FROM advertising_providers WHERE id = ?
  `).get(normalized.providerId);
  if (!provider) return { accepted: false, reason: 'provider_not_approved' };
  if (provider.state !== 'approved' || !provider.rewarded_traffic_authorized_at || !provider.cash_rewards_authorized_at) {
    return { accepted: false, reason: 'provider_not_approved' };
  }
  const user = database.prepare("SELECT id FROM users WHERE id = ? AND state = 'active'").get(normalized.userId);
  if (!user) return { accepted: false, reason: 'user_not_active' };

  const receivedAt = new Date(now).toISOString();
  try {
    return database.transaction(() => {
      if (database.prepare('SELECT 1 FROM video_ad_lifecycle_events WHERE provider_id = ? AND external_event_id = ?').get(normalized.providerId, normalized.externalEventId)) {
        return { accepted: false, reason: 'duplicate_event' };
      }
      if (normalized.state === 'validated' && (
        database.prepare('SELECT 1 FROM provider_conversion_claims WHERE provider_id = ? AND external_conversion_id = ?').get(normalized.providerId, normalized.externalConversionId)
        || database.prepare(`SELECT 1 FROM contest_ad_events WHERE provider_id = ? AND external_conversion_id = ? AND state = 'accepted' LIMIT 1`).get(normalized.providerId, normalized.externalConversionId)
      )) {
        return { accepted: false, reason: 'duplicate_conversion' };
      }
      let attempt = database.prepare('SELECT * FROM video_ad_attempts WHERE provider_id = ? AND external_attempt_id = ?').get(normalized.providerId, normalized.externalAttemptId);
      if (normalized.state === 'started') {
        if (attempt) return { accepted: false, reason: 'duplicate_attempt' };
        const activeContest = currentContestRow(database);
        if (!activeContest || activeContest.phase !== 'active') return { accepted: false, reason: 'cycle_not_active' };
        const attemptId = randomUUID();
        database.prepare(`
          INSERT INTO video_ad_attempts (
            id, contest_id, provider_id, user_id, external_attempt_id, state,
            started_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'started', ?, ?, ?)
        `).run(attemptId, activeContest.id,
          normalized.providerId, normalized.userId, normalized.externalAttemptId,
          iso(normalized.occurredAt), receivedAt, receivedAt);
        const lifecycleEventId = randomUUID();
        database.prepare(`
          INSERT INTO video_ad_lifecycle_events (
            id, attempt_id, provider_id, external_event_id, state, origin,
            provider_occurred_at, received_at, signature_verified_at, payload_sha256,
            rejection_code, reason
          ) VALUES (?, ?, ?, ?, 'started', 'provider', ?, ?, ?, ?, NULL, NULL)
        `).run(lifecycleEventId, attemptId, normalized.providerId, normalized.externalEventId,
          iso(normalized.occurredAt), receivedAt, iso(normalized.signatureVerifiedAt), normalized.payloadSha256);
        return { accepted: true, state: 'started', attemptId, counted: false };
      }

      if (!attempt || attempt.user_id !== normalized.userId) return { accepted: false, reason: 'attempt_not_found' };
      if (!canTransitionVideoAdState(attempt.state, normalized.state)) return { accepted: false, reason: 'invalid_transition' };
      if (normalized.state === 'validated' && attempt.state !== 'completed') return { accepted: false, reason: 'not_completed' };
      const lifecycleEventId = randomUUID();
      const rejectedAt = normalized.state === 'rejected' ? iso(normalized.occurredAt) : attempt.rejected_at;
      const cancelledAt = normalized.state === 'cancelled' ? iso(normalized.occurredAt) : attempt.cancelled_at;
      const validatedAt = normalized.state === 'validated' ? iso(normalized.occurredAt) : attempt.validated_at;
      let countedEventId = attempt.counted_event_id;
      let acceptedResult = null;
      let counterReversed = false;
      let requiresHumanReview = false;
      const reason = normalized.reason || normalized.rejectionCode || `État fournisseur vérifié : ${normalized.state}.`;

      if (normalized.state === 'validated') {
        const contest = currentContestRow(database);
        if (!contest || contest.phase !== 'active' || attempt.contest_id !== contest.id) {
          return { accepted: false, reason: 'cycle_not_active' };
        }
        const completedAt = Date.parse(attempt.completed_at);
        if (!Number.isFinite(completedAt) || normalized.providerConfirmedAt < completedAt) {
          return { accepted: false, reason: 'invalid_timestamp' };
        }
        const count = contest.validated_video_ads + 1;
        const reached = count === contest.target_video_ads;
        const reviewEndsAt = reached ? iso(now + REVIEW_WINDOW_MS) : null;
        countedEventId = randomUUID();
        database.prepare(`
          INSERT INTO provider_conversion_claims (provider_id, external_conversion_id, source_event_id, claimed_at)
          VALUES (?, ?, ?, ?)
        `).run(normalized.providerId, normalized.externalConversionId, countedEventId, receivedAt);
        database.prepare(`
          INSERT INTO contest_ad_events (
            id, contest_id, provider_id, external_event_id, external_conversion_id,
            user_id, kind, state, completed_at, provider_confirmed_at,
            signature_verified_at, payload_sha256, accepted_at, received_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'video_ad', 'accepted', ?, ?, ?, ?, ?, ?)
        `).run(
          countedEventId, contest.id, normalized.providerId, normalized.externalEventId,
          normalized.externalConversionId, normalized.userId, attempt.completed_at,
          iso(normalized.providerConfirmedAt), iso(normalized.signatureVerifiedAt), normalized.payloadSha256,
          receivedAt, receivedAt,
        );
        database.prepare(`
          INSERT INTO contest_participants (contest_id, user_id, validated_video_ads, last_counted_at)
          VALUES (?, ?, 1, ?)
          ON CONFLICT (contest_id, user_id) DO UPDATE SET
            validated_video_ads = contest_participants.validated_video_ads + 1,
            last_counted_at = excluded.last_counted_at
        `).run(contest.id, normalized.userId, receivedAt);
        database.prepare(`
          UPDATE leaderboard_contests
          SET validated_video_ads = ?, phase = ?, target_reached_at = ?, review_ends_at = ?
          WHERE id = ? AND phase = 'active'
        `).run(count, reached ? 'provisional' : 'active', reached ? receivedAt : null, reviewEndsAt, contest.id);
        database.prepare(`
          INSERT INTO video_ad_lifecycle_events (
            id, attempt_id, provider_id, external_event_id, state, origin,
            provider_occurred_at, received_at, signature_verified_at,
            provider_confirmed_at, payload_sha256, rejection_code, reason
          ) VALUES (?, ?, ?, ?, 'validated', 'provider', ?, ?, ?, ?, ?, NULL, NULL)
        `).run(lifecycleEventId, attempt.id, normalized.providerId, normalized.externalEventId,
          iso(normalized.occurredAt), receivedAt, iso(normalized.signatureVerifiedAt),
          iso(normalized.providerConfirmedAt), normalized.payloadSha256);
        database.prepare(`
          UPDATE video_ad_attempts SET contest_id = ?, state = 'validated', validated_at = ?,
            counted_event_id = ?, updated_at = ? WHERE id = ?
        `).run(contest.id, validatedAt, countedEventId, receivedAt, attempt.id);
        if (reached) {
          const revision = database.prepare("SELECT COALESCE(MAX(revision), 0) AS revision FROM leaderboard_snapshots WHERE contest_id = ? AND kind = 'provisional'").get(contest.id).revision + 1;
          insertSnapshot(database, contest, 'provisional', revision);
          appendAudit(database, {
            actorUserId: null,
            action: 'contest.target_reached',
            targetKind: 'contest',
            targetId: contest.id,
            reason: 'Seuil serveur atteint après acceptation d’un événement vidéo validé côté fournisseur; fenêtre de revue de 24 h démarrée.',
            requestId,
          });
        }
        acceptedResult = { contestId: contest.id, cycleNumber: contest.cycle_number, validatedAds: count, provisional: reached };
        return { accepted: true, state: 'validated', attemptId: attempt.id, counted: true, ...acceptedResult };
      }

      database.prepare(`
        INSERT INTO video_ad_lifecycle_events (
          id, attempt_id, provider_id, external_event_id, state, origin,
          provider_occurred_at, received_at, signature_verified_at, payload_sha256,
          rejection_code, reason
        ) VALUES (?, ?, ?, ?, ?, 'provider', ?, ?, ?, ?, ?, ?)
      `).run(lifecycleEventId, attempt.id, normalized.providerId, normalized.externalEventId,
        normalized.state, iso(normalized.occurredAt), receivedAt, iso(normalized.signatureVerifiedAt),
        normalized.payloadSha256, normalized.rejectionCode || null,
        normalized.state === 'rejected' || normalized.state === 'cancelled' ? reason : null);
      const completedAt = normalized.state === 'completed' ? iso(normalized.occurredAt) : attempt.completed_at;
      database.prepare(`
        UPDATE video_ad_attempts SET state = ?, completed_at = ?, rejected_at = ?, cancelled_at = ?,
          rejection_code = ?, updated_at = ? WHERE id = ?
      `).run(normalized.state, completedAt, rejectedAt, cancelledAt,
        normalized.state === 'rejected' ? normalized.rejectionCode || null : attempt.rejection_code,
        receivedAt, attempt.id);

      if (normalized.state === 'cancelled' && attempt.state === 'validated' && attempt.counted_event_id) {
        const contest = database.prepare('SELECT * FROM leaderboard_contests WHERE id = ?').get(attempt.contest_id);
        if (contest && ['active', 'provisional'].includes(contest.phase)) {
          const alreadyCorrected = database.prepare(`
            SELECT 1 FROM contest_counter_adjustments WHERE source_event_id = ?
            UNION ALL SELECT 1 FROM contest_ad_event_reversals WHERE source_event_id = ?
            LIMIT 1
          `).get(attempt.counted_event_id, attempt.counted_event_id);
          const participant = database.prepare('SELECT validated_video_ads FROM contest_participants WHERE contest_id = ? AND user_id = ?').get(contest.id, attempt.user_id);
          if (alreadyCorrected || !participant || participant.validated_video_ads < 1 || contest.validated_video_ads < 1) {
            requiresHumanReview = true;
            appendAudit(database, {
              actorUserId: null,
              action: 'contest.provider_cancellation_requires_human_review',
              targetKind: 'video_ad_event',
              targetId: attempt.counted_event_id,
              reason: `${reason} Une correction existe déjà ou le compteur doit être rapproché manuellement.`,
              requestId,
            });
            return {
              accepted: true,
              state: 'cancelled',
              attemptId: attempt.id,
              counted: false,
              counterReversed: false,
              requiresHumanReview,
            };
          }
          database.prepare(`
            INSERT INTO contest_ad_event_reversals (
              id, contest_id, user_id, source_event_id, cancellation_event_id,
              actor_user_id, reason, created_at
            ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
          `).run(randomUUID(), contest.id, attempt.user_id, attempt.counted_event_id, lifecycleEventId, reason.slice(0, 240), receivedAt);
          database.prepare(`
            UPDATE contest_participants
            SET validated_video_ads = validated_video_ads - 1,
              last_counted_at = COALESCE(
                (SELECT MAX(accepted_at) FROM contest_ad_events AS remaining
                 WHERE remaining.contest_id = ? AND remaining.user_id = ? AND remaining.state = 'accepted'
                   AND NOT EXISTS (SELECT 1 FROM contest_counter_adjustments AS adjustment WHERE adjustment.source_event_id = remaining.id)
                   AND NOT EXISTS (SELECT 1 FROM contest_ad_event_reversals AS reversal WHERE reversal.source_event_id = remaining.id)),
                ?
              )
            WHERE contest_id = ? AND user_id = ?
          `).run(contest.id, attempt.user_id, receivedAt, contest.id, attempt.user_id);
          database.prepare('DELETE FROM contest_participants WHERE contest_id = ? AND user_id = ? AND validated_video_ads = 0').run(contest.id, attempt.user_id);
          const decrementedCount = contest.validated_video_ads - 1;
          const reopened = contest.phase === 'provisional' && decrementedCount < contest.target_video_ads;
          database.prepare(`
            UPDATE leaderboard_contests SET validated_video_ads = ?, phase = ?,
              target_reached_at = ?, review_ends_at = ? WHERE id = ?
          `).run(decrementedCount, reopened ? 'active' : contest.phase,
            reopened ? null : contest.target_reached_at, reopened ? null : contest.review_ends_at, contest.id);
          appendAudit(database, {
            actorUserId: null,
            action: 'contest.provider_event_cancelled',
            targetKind: 'video_ad_event',
            targetId: attempt.counted_event_id,
            reason,
            requestId,
          });
          counterReversed = true;
          acceptedResult = { contestId: contest.id, validatedAds: decrementedCount, reopened };
        } else {
          requiresHumanReview = true;
          appendAudit(database, {
            actorUserId: null,
            action: 'contest.provider_cancellation_requires_human_review',
            targetKind: 'video_ad_event',
            targetId: attempt.counted_event_id,
            reason: `${reason} Le classement est déjà finalisé; aucune ligne historique n’a été modifiée.`,
            requestId,
          });
        }
      }
      return {
        accepted: true,
        state: normalized.state,
        attemptId: attempt.id,
        counted: false,
        counterReversed,
        requiresHumanReview,
        ...(acceptedResult ?? {}),
      };
    }).immediate();
  } catch (error) {
    if (error?.code === 'SQLITE_CONSTRAINT_UNIQUE') return { accepted: false, reason: 'duplicate_event' };
    throw error;
  }
}

export function applyVerifiedEventCorrection(database, { contestId, eventId, userId, reason, actorUserId, requestId }) {
  if (typeof reason !== 'string' || reason.trim().length < 8 || reason.trim().length > 240) {
    const error = new Error('A correction reason of 8 to 240 characters is required.');
    error.code = 'INVALID_REASON';
    throw error;
  }
  return database.transaction(() => {
    const contest = database.prepare('SELECT * FROM leaderboard_contests WHERE id = ?').get(contestId);
    if (!contest || !['active', 'provisional'].includes(contest.phase)) {
      const error = new Error('This contest cannot be corrected in its current state.');
      error.code = 'CONTEST_NOT_CORRECTABLE';
      throw error;
    }
    const event = database.prepare(`
      SELECT id FROM contest_ad_events
      WHERE id = ? AND contest_id = ? AND user_id = ? AND state = 'accepted' AND kind = 'video_ad'
    `).get(eventId, contestId, userId);
    if (!event) {
      const error = new Error('A correction must reference one accepted video event for this member and cycle.');
      error.code = 'EVENT_NOT_FOUND';
      throw error;
    }
    if (database.prepare(`
      SELECT 1 FROM contest_counter_adjustments WHERE source_event_id = ?
      UNION ALL SELECT 1 FROM contest_ad_event_reversals WHERE source_event_id = ?
      LIMIT 1
    `).get(eventId, eventId)) {
      const error = new Error('This video event already has an append-only correction or cancellation.');
      error.code = 'EVENT_ALREADY_CORRECTED';
      throw error;
    }
    const participant = database.prepare('SELECT validated_video_ads FROM contest_participants WHERE contest_id = ? AND user_id = ?').get(contestId, userId);
    if (!participant || participant.validated_video_ads < 1 || contest.validated_video_ads < 1) {
      const error = new Error('The verified event cannot be reversed against the current aggregate.');
      error.code = 'INVALID_ADJUSTMENT';
      throw error;
    }
    const now = new Date().toISOString();
    database.prepare(`
      INSERT INTO contest_counter_adjustments (id, contest_id, user_id, delta_video_ads, reason, source_event_id, actor_user_id, created_at)
      VALUES (?, ?, ?, -1, ?, ?, ?, ?)
    `).run(randomUUID(), contestId, userId, reason.trim(), eventId, actorUserId, now);
    database.prepare(`
      UPDATE contest_participants
      SET validated_video_ads = validated_video_ads - 1,
        last_counted_at = COALESCE(
          (SELECT MAX(accepted_at) FROM contest_ad_events AS remaining
           WHERE remaining.contest_id = ? AND remaining.user_id = ? AND remaining.state = 'accepted'
             AND NOT EXISTS (SELECT 1 FROM contest_counter_adjustments AS adjustment WHERE adjustment.source_event_id = remaining.id)
             AND NOT EXISTS (SELECT 1 FROM contest_ad_event_reversals AS reversal WHERE reversal.source_event_id = remaining.id)),
          ?
        )
      WHERE contest_id = ? AND user_id = ?
    `).run(contestId, userId, now, contestId, userId);
    database.prepare('DELETE FROM contest_participants WHERE contest_id = ? AND user_id = ? AND validated_video_ads = 0').run(contestId, userId);

    const decrementedCount = contest.validated_video_ads - 1;
    const reopened = contest.phase === 'provisional' && decrementedCount < contest.target_video_ads;
    database.prepare(`
      UPDATE leaderboard_contests
      SET validated_video_ads = ?, phase = ?, target_reached_at = ?, review_ends_at = ?
      WHERE id = ?
    `).run(
      decrementedCount,
      reopened ? 'active' : contest.phase,
      reopened ? null : contest.target_reached_at,
      reopened ? null : contest.review_ends_at,
      contestId,
    );
    appendAudit(database, {
      actorUserId,
      action: 'contest.verified_event_reversed',
      targetKind: 'contest',
      targetId: contestId,
      reason: reason.trim(),
      requestId,
    });
    return { contestId, reversedEventId: eventId, validatedAds: decrementedCount, reopened };
  }).immediate();
}

export function approveContestFinalization(database, { contestId, reviewerUserId, reason, requestId, now = Date.now() }) {
  if (typeof reason !== 'string' || reason.trim().length < 8 || reason.trim().length > 240) {
    const error = new Error('A human review reason of 8 to 240 characters is required.');
    error.code = 'INVALID_REASON';
    throw error;
  }
  const review = database.transaction(() => {
    const reviewer = database.prepare("SELECT id FROM users WHERE id = ? AND role = 'admin' AND state = 'active'").get(reviewerUserId);
    if (!reviewer) {
      const error = new Error('An active administrator is required to approve finalization.');
      error.code = 'ADMIN_REQUIRED';
      throw error;
    }
    const contest = database.prepare('SELECT * FROM leaderboard_contests WHERE id = ?').get(contestId);
    if (!contest || contest.phase !== 'provisional') {
      const error = new Error('Only a provisional leaderboard can be submitted for final human review.');
      error.code = 'FINALIZATION_NOT_REVIEWABLE';
      throw error;
    }
    const reviewEndsAt = parseReviewEndsAt(contest.review_ends_at);
    if (!Number.isFinite(reviewEndsAt) || !Number.isFinite(now) || reviewEndsAt > now) {
      const error = new Error('A valid 24-hour contest window must end before human final approval.');
      error.code = 'FINALIZATION_NOT_DUE';
      throw error;
    }
    const unresolvedDisputes = database.prepare("SELECT COUNT(*) AS count FROM contest_disputes WHERE contest_id = ? AND state IN ('open', 'investigating')").get(contest.id).count;
    if (unresolvedDisputes > 0) {
      const error = new Error('All open contestations must receive a human decision before final approval.');
      error.code = 'FINALIZATION_HAS_OPEN_DISPUTES';
      throw error;
    }
    const participantCount = database.prepare('SELECT COUNT(*) AS count FROM contest_participants WHERE contest_id = ? AND validated_video_ads > 0').get(contest.id).count;
    if (participantCount < TOP_RANK_COUNT) {
      const error = new Error('Exactly 100 eligible participants are required for the fixed 100-position ranking.');
      error.code = 'FINALIZATION_INSUFFICIENT_PARTICIPANTS';
      throw error;
    }
    const provisionalSnapshot = database.prepare(`
      SELECT id FROM leaderboard_snapshots
      WHERE contest_id = ? AND kind = 'provisional'
      ORDER BY revision DESC LIMIT 1
    `).get(contest.id);
    if (!provisionalSnapshot) {
      const error = new Error('A provisional immutable snapshot is required for review.');
      error.code = 'FINALIZATION_SNAPSHOT_MISSING';
      throw error;
    }
    const snapshotRows = database.prepare('SELECT COUNT(*) AS count FROM leaderboard_snapshot_rows WHERE snapshot_id = ?').get(provisionalSnapshot.id).count;
    if (snapshotRows !== TOP_RANK_COUNT) {
      const error = new Error('The provisional snapshot must contain exactly 100 ranked positions.');
      error.code = 'FINALIZATION_SNAPSHOT_INCOMPLETE';
      throw error;
    }
    if (administratorHandledContestDispute(database, contest.id, reviewerUserId)) {
      const error = new Error('An administrator who handled a dispute in this contest cannot approve its provisional snapshot.');
      error.code = 'FINALIZATION_REVIEWER_HANDLED_DISPUTE';
      throw error;
    }
    const latestReview = database.prepare(`
      SELECT decision FROM contest_finalization_reviews
      WHERE contest_id = ? AND provisional_snapshot_id = ?
      ORDER BY reviewed_at DESC, id DESC LIMIT 1
    `).get(contest.id, provisionalSnapshot.id);
    if (latestReview?.decision === 'approved') {
      const error = new Error('This provisional snapshot already has an approval.');
      error.code = 'FINALIZATION_ALREADY_APPROVED';
      throw error;
    }

    const reviewId = randomUUID();
    const reviewedAt = new Date(now).toISOString();
    database.prepare(`
      INSERT INTO contest_finalization_reviews (
        id, contest_id, provisional_snapshot_id, reviewer_user_id,
        decision, reason, reviewed_at
      ) VALUES (?, ?, ?, ?, 'approved', ?, ?)
    `).run(reviewId, contest.id, provisionalSnapshot.id, reviewerUserId, reason.trim(), reviewedAt);
    appendAudit(database, {
      actorUserId: reviewerUserId,
      action: 'contest.human_finalization_approved',
      targetKind: 'contest_finalization_review',
      targetId: reviewId,
      reason: reason.trim(),
      requestId,
    });
    return { id: reviewId, contestId: contest.id, provisionalSnapshotId: provisionalSnapshot.id, decision: 'approved', reviewedAt };
  }).immediate();

  return { review, results: finalizeExpiredContests(database, now) };
}

export function finalizeExpiredContests(database, now = Date.now()) {
  // Do not compare timestamp strings in SQL: malformed values can sort before
  // an ISO timestamp and must never be treated as an expired review window.
  const provisional = database.prepare(`
    SELECT id, cycle_number, review_ends_at FROM leaderboard_contests
    WHERE phase = 'provisional'
    ORDER BY cycle_number ASC
  `).all();
  const candidates = provisional.filter((candidate) => {
    const reviewEndsAt = parseReviewEndsAt(candidate.review_ends_at);
    return !Number.isFinite(reviewEndsAt) || (Number.isFinite(now) && reviewEndsAt <= now);
  });
  const results = [];

  for (const candidate of candidates) {
    const outcome = database.transaction(() => {
      const contest = database.prepare('SELECT * FROM leaderboard_contests WHERE id = ?').get(candidate.id);
      if (!contest || contest.phase !== 'provisional') {
        return { cycleNumber: candidate.cycle_number, status: 'not_due' };
      }
      const reviewEndsAt = parseReviewEndsAt(contest.review_ends_at);
      if (!Number.isFinite(reviewEndsAt)) {
        const alreadyHeld = database.prepare("SELECT 1 FROM audit_log WHERE target_kind = 'contest' AND target_id = ? AND action = 'contest.finalization_held_invalid_review_end' LIMIT 1").get(contest.id);
        if (!alreadyHeld) appendAudit(database, {
          actorUserId: null,
          action: 'contest.finalization_held_invalid_review_end',
          targetKind: 'contest',
          targetId: contest.id,
          reason: 'Finalisation suspendue : échéance de revue absente ou invalide; aucune période de revue ne peut être confirmée.',
          requestId: `scheduler-${contest.cycle_number}`,
        });
        return { cycleNumber: candidate.cycle_number, status: 'held_invalid_review_end' };
      }
      if (!Number.isFinite(now) || reviewEndsAt > now) {
        return { cycleNumber: candidate.cycle_number, status: 'not_due' };
      }
      const unresolvedDisputes = database.prepare("SELECT COUNT(*) AS count FROM contest_disputes WHERE contest_id = ? AND state IN ('open', 'investigating')").get(contest.id).count;
      if (unresolvedDisputes > 0) {
        const alreadyHeld = database.prepare("SELECT 1 FROM audit_log WHERE target_kind = 'contest' AND target_id = ? AND action = 'contest.finalization_held_open_disputes' LIMIT 1").get(contest.id);
        if (!alreadyHeld) appendAudit(database, {
          actorUserId: null,
          action: 'contest.finalization_held_open_disputes',
          targetKind: 'contest',
          targetId: contest.id,
          reason: `Finalisation suspendue : ${unresolvedDisputes} contestation(s) requiert/requièrent une revue humaine.`,
          requestId: `scheduler-${contest.cycle_number}`,
        });
        return { cycleNumber: contest.cycle_number, status: 'held_open_disputes', unresolvedDisputes };
      }
      const participantCount = database.prepare('SELECT COUNT(*) AS count FROM contest_participants WHERE contest_id = ? AND validated_video_ads > 0').get(contest.id).count;
      if (participantCount < TOP_RANK_COUNT) {
        const alreadyHeld = database.prepare("SELECT 1 FROM audit_log WHERE target_kind = 'contest' AND target_id = ? AND action = 'contest.finalization_held' LIMIT 1").get(contest.id);
        if (!alreadyHeld) appendAudit(database, {
          actorUserId: null,
          action: 'contest.finalization_held',
          targetKind: 'contest',
          targetId: contest.id,
          reason: `Résultat non finalisé : ${participantCount} participant(s) admissible(s), 100 gagnants distincts sont requis. Aucune place fictive ne sera créée.`,
          requestId: `scheduler-${contest.cycle_number}`,
        });
        return { cycleNumber: contest.cycle_number, status: 'held_insufficient_participants', participantCount };
      }

      const provisionalSnapshot = database.prepare(`
        SELECT id FROM leaderboard_snapshots
        WHERE contest_id = ? AND kind = 'provisional'
        ORDER BY revision DESC LIMIT 1
      `).get(contest.id);
      if (!provisionalSnapshot) {
        const alreadyHeld = database.prepare("SELECT 1 FROM audit_log WHERE target_kind = 'contest' AND target_id = ? AND action = 'contest.finalization_held_missing_snapshot' LIMIT 1").get(contest.id);
        if (!alreadyHeld) appendAudit(database, {
          actorUserId: null,
          action: 'contest.finalization_held_missing_snapshot',
          targetKind: 'contest',
          targetId: contest.id,
          reason: 'Finalisation suspendue : aucun snapshot provisoire immuable à soumettre à la revue humaine.',
          requestId: `scheduler-${contest.cycle_number}`,
        });
        return { cycleNumber: contest.cycle_number, status: 'held_missing_provisional_snapshot' };
      }
      const latestReview = database.prepare(`
        SELECT reviews.id, reviews.decision, reviews.reviewer_user_id
        FROM contest_finalization_reviews AS reviews
        JOIN users AS reviewers ON reviewers.id = reviews.reviewer_user_id
        WHERE reviews.contest_id = ? AND reviews.provisional_snapshot_id = ?
          AND reviewers.role = 'admin' AND reviewers.state = 'active'
        ORDER BY reviews.reviewed_at DESC, reviews.id DESC LIMIT 1
      `).get(contest.id, provisionalSnapshot.id);
      if (!latestReview || latestReview.decision !== 'approved') {
        const reviewId = latestReview?.id ?? provisionalSnapshot.id;
        const alreadyHeld = database.prepare("SELECT 1 FROM audit_log WHERE target_kind = 'contest_finalization_review' AND target_id = ? AND action = 'contest.finalization_awaiting_human_approval' LIMIT 1").get(reviewId);
        if (!alreadyHeld) appendAudit(database, {
          actorUserId: null,
          action: 'contest.finalization_awaiting_human_approval',
          targetKind: 'contest_finalization_review',
          targetId: reviewId,
          reason: 'Les 24 heures sont écoulées, mais le snapshot attend une approbation humaine explicite par un administrateur actif.',
          requestId: `scheduler-${contest.cycle_number}`,
        });
        return { cycleNumber: contest.cycle_number, status: 'awaiting_human_approval', decision: latestReview?.decision ?? null };
      }

      const currentRevision = database.prepare("SELECT COALESCE(MAX(revision), 0) AS revision FROM leaderboard_snapshots WHERE contest_id = ? AND kind = 'final'").get(contest.id).revision;
      const snapshot = insertFinalSnapshotFromApprovedProvisional(
        database, contest, currentRevision + 1, provisionalSnapshot.id,
      );
      if (snapshot.rows.length !== TOP_RANK_COUNT) throw new Error('Final snapshot must contain exactly 100 ranked participants.');

      // Legacy contest_funding counters are not authoritative. Rewards stay
      // waiting until a reviewed reconciliation is explicitly allocated below
      // the dedicated financial-service boundary; this code never sends money.
      const payoutState = 'waiting_funds';
      const insertPayout = database.prepare(`
        INSERT INTO contest_payouts (
          id, contest_id, user_id, final_snapshot_id, position, amount_cents,
          state, reason, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      snapshot.rows.forEach((row) => {
        const position = row.position;
        const amount = row.prize_cents;
        const payoutId = randomUUID();
        insertPayout.run(
          payoutId, contest.id, row.user_id, snapshot.id, position, amount, payoutState,
          payoutState === 'waiting_funds' ? 'Allocation comptable complète depuis les fonds vérifiés requise; aucun paiement envoyé.' : null,
          new Date(now).toISOString(), new Date(now).toISOString(),
        );
        database.prepare(`
          INSERT INTO contest_payout_history (id, payout_id, contest_id, from_state, to_state, amount_cents, reason, occurred_at)
          VALUES (?, ?, ?, NULL, ?, ?, ?, ?)
        `).run(randomUUID(), payoutId, contest.id, payoutState, amount, 'État initial créé après finalisation; aucun paiement envoyé.', new Date(now).toISOString());
      });

      database.prepare("UPDATE leaderboard_contests SET phase = 'finalized', finalized_at = ? WHERE id = ?").run(new Date(now).toISOString(), contest.id);
      appendAudit(database, {
        actorUserId: null,
        action: 'contest.finalized',
        targetKind: 'contest',
        targetId: contest.id,
        reason: 'Période de contestation de 24 h terminée; snapshot final et 100 états de récompense créés.',
        requestId: `scheduler-${contest.cycle_number}`,
      });

      const nextCycle = contest.cycle_number + 1;
      const fundingPlan = planVerifiedCycleFunding(database, PRIZE_BUDGET_CENTS);
      if (!fundingPlan.sufficient) {
        const message = `Renouvellement du cycle #${nextCycle} refusé : ${PRIZE_BUDGET_CENTS} centimes EUR vérifiés et disponibles sont requis; ${fundingPlan.availableCents} centimes sont disponibles. Le cycle #${contest.cycle_number} reste finalisé et ses résultats/récompenses légitimes sont conservés; aucun nouveau cycle actif ni aucune nouvelle récompense n’a été créé.`;
        appendAudit(database, {
          actorUserId: null,
          action: 'contest.next_cycle_start_blocked_funding',
          targetKind: 'contest',
          targetId: contest.id,
          reason: `Renouvellement cycle #${nextCycle} bloqué : ${fundingPlan.availableCents}/${PRIZE_BUDGET_CENTS} centimes disponibles. Cycle #${contest.cycle_number} conservé finalisé; aucun nouveau cycle actif ni récompense créée.`,
          requestId: `scheduler-${nextCycle}`,
        });
        return {
          cycleNumber: contest.cycle_number, status: 'finalized',
          renewalStatus: 'blocked_insufficient_funds', requiredCents: PRIZE_BUDGET_CENTS,
          availableCents: fundingPlan.availableCents, message,
        };
      }

      const nextId = randomUUID();
      const timestamp = new Date(now).toISOString();
      database.prepare(`
        INSERT INTO leaderboard_contests (id, cycle_number, target_video_ads, validated_video_ads, phase, started_at, created_at)
        VALUES (?, ?, ?, 0, 'active', ?, ?)
      `).run(nextId, nextCycle, LEADERBOARD_GOAL_ADS, timestamp, timestamp);
      database.prepare(`
        INSERT INTO contest_funding (contest_id, budget_required_cents, funds_verified_cents, funds_available_cents, funds_reserved_cents, updated_at)
        VALUES (?, ?, 0, 0, 0, ?)
      `).run(nextId, PRIZE_BUDGET_CENTS, timestamp);
      reserveVerifiedCycleFunding(database, {
        contestId: nextId, actorUserId: null,
        requestId: `scheduler-${nextCycle}`, now,
      });
      appendAudit(database, {
        actorUserId: null,
        action: 'contest.next_cycle_started',
        targetKind: 'contest',
        targetId: nextId,
        reason: `Cycle #${nextCycle} ouvert automatiquement après réservation transactionnelle du budget complet depuis le pool vérifié.`,
        requestId: `scheduler-${nextCycle}`,
      });
      return { cycleNumber: contest.cycle_number, status: 'finalized', nextCycle };
    }).immediate();
    results.push(outcome);
  }
  return results;
}

export function getCurrentLeaderboard(database, userId) {
  const current = currentContestRow(database);
  if (!current) return { current: null, rows: [], currentUser: null, activity: [], history: [] };

  const ranked = orderedParticipants(database, current.id).map((row, index) => ({
    pseudonym: safePseudonym(row, index + 1),
    validatedAds: row.validated_video_ads,
    position: index + 1,
    rewardCents: getPrizeForRank(index + 1),
    lastCountedAt: row.last_counted_at,
  }));
  const user = database.prepare(`
    SELECT participants.user_id, participants.validated_video_ads, participants.last_counted_at,
      users.pseudonym
    FROM contest_participants AS participants
    JOIN users ON users.id = participants.user_id
    WHERE participants.contest_id = ? AND participants.user_id = ? AND participants.validated_video_ads > 0
  `).get(current.id, userId);
  let currentUser = null;
  if (user) {
    const position = database.prepare(`
      SELECT 1 + COUNT(*) AS position
      FROM contest_participants AS other
      WHERE other.contest_id = ? AND other.validated_video_ads > 0 AND (
        other.validated_video_ads > ?
        OR (other.validated_video_ads = ? AND other.last_counted_at < ?)
        OR (other.validated_video_ads = ? AND other.last_counted_at = ? AND other.user_id < ?)
      )
    `).get(current.id, user.validated_video_ads, user.validated_video_ads, user.last_counted_at,
      user.validated_video_ads, user.last_counted_at, user.user_id).position;
    currentUser = {
      userId: user.user_id,
      pseudonym: safePseudonym(user, position),
      validatedAds: user.validated_video_ads,
      position,
      rewardCents: getPrizeForRank(position),
      lastCountedAt: user.last_counted_at,
    };
  }
  const activity = database.prepare(`
    SELECT events.id, events.accepted_at AS at FROM contest_ad_events AS events
    WHERE events.contest_id = ? AND events.user_id = ? AND events.kind = 'video_ad' AND events.state = 'accepted'
      AND NOT EXISTS (SELECT 1 FROM contest_counter_adjustments AS adjustments WHERE adjustments.source_event_id = events.id)
      AND NOT EXISTS (SELECT 1 FROM contest_ad_event_reversals AS reversals WHERE reversals.source_event_id = events.id)
    ORDER BY events.accepted_at DESC LIMIT 5
  `).all(current.id, userId);
  return { current: contestView(current), rows: ranked, currentUser, activity, history: getLeaderboardHistory(database, userId) };
}

export function getMemberVideoHistory(database, userId, limit = 100) {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const attempts = database.prepare(`
    SELECT attempts.id, contests.cycle_number AS cycleNumber,
      attempts.state, attempts.started_at AS startedAt, attempts.completed_at AS completedAt,
      attempts.validated_at AS validatedAt, attempts.rejected_at AS rejectedAt,
      attempts.cancelled_at AS cancelledAt, attempts.rejection_code AS rejectionCode,
      events.accepted_at AS countedAt,
      CASE WHEN attempts.counted_event_id IS NOT NULL AND (
        EXISTS (SELECT 1 FROM contest_counter_adjustments WHERE source_event_id = attempts.counted_event_id)
        OR EXISTS (SELECT 1 FROM contest_ad_event_reversals WHERE source_event_id = attempts.counted_event_id)
      ) THEN 1 ELSE 0 END AS corrected
    FROM video_ad_attempts AS attempts
    LEFT JOIN leaderboard_contests AS contests ON contests.id = attempts.contest_id
    LEFT JOIN contest_ad_events AS events ON events.id = attempts.counted_event_id
    WHERE attempts.user_id = ?
    ORDER BY attempts.updated_at DESC, attempts.id DESC
    LIMIT ?
  `).all(userId, safeLimit);
  const revenueEntries = database.prepare(`
    SELECT entries.id, entries.attempt_id AS attemptId, entries.stage,
      entries.entry_type AS entryType, entries.amount_minor_units AS amountMinorUnits,
      entries.currency_code AS currencyCode, entries.reason,
      entries.recorded_at AS recordedAt, entries.effective_at AS effectiveAt
    FROM video_ad_revenue_entries AS entries
    JOIN video_ad_attempts AS attempts ON attempts.id = entries.attempt_id
    WHERE attempts.user_id = ?
    ORDER BY entries.recorded_at DESC, entries.id DESC
    LIMIT ?
  `).all(userId, safeLimit);
  return { attempts, revenueEntries };
}

export function getPublicLeaderboard(database) {
  const current = currentContestRow(database);
  const rows = current ? orderedParticipants(database, current.id).map((row, index) => ({
    position: index + 1,
    pseudonym: publicPseudonym(safePseudonym(row, index + 1), index + 1),
    validatedAds: row.validated_video_ads,
    rewardCents: getPrizeForRank(index + 1),
  })) : [];
  const history = database.prepare("SELECT * FROM leaderboard_contests WHERE phase = 'finalized' ORDER BY cycle_number DESC LIMIT 20").all();
  const archived = history.map((contest) => {
    const snapshot = database.prepare(`
      SELECT id FROM leaderboard_snapshots
      WHERE contest_id = ? AND kind = 'final'
      ORDER BY revision DESC LIMIT 1
    `).get(contest.id);
    const archivedRows = snapshot ? database.prepare(`
      SELECT rows.position, rows.pseudonym_snapshot AS pseudonym,
        rows.validated_video_ads AS validatedAds, rows.prize_cents AS rewardCents,
        users.state AS userState
      FROM leaderboard_snapshot_rows AS rows
      JOIN users ON users.id = rows.user_id
      WHERE rows.snapshot_id = ?
      ORDER BY rows.position ASC
    `).all(snapshot.id).map((row) => {
      const { userState, ...publicRow } = row;
      return { ...publicRow, pseudonym: publicPseudonym(row.pseudonym, row.position, userState === 'closed') };
    }) : [];
    return { ...contestView(contest), rows: archivedRows };
  });
  return { current: contestView(current), rows, history: archived };
}

export function getLeaderboardHistory(database, userId) {
  const contests = database.prepare("SELECT * FROM leaderboard_contests WHERE phase = 'finalized' ORDER BY cycle_number DESC").all();
  return contests.map((contest) => {
    const snapshot = database.prepare(`
      SELECT id FROM leaderboard_snapshots
      WHERE contest_id = ? AND kind = 'final'
      ORDER BY revision DESC LIMIT 1
    `).get(contest.id);
    const rows = snapshot ? database.prepare(`
      SELECT snapshot_rows.pseudonym_snapshot AS pseudonym,
        snapshot_rows.position,
        snapshot_rows.validated_video_ads AS validatedAds,
        snapshot_rows.prize_cents AS rewardCents,
        users.state AS userState
      FROM leaderboard_snapshot_rows AS snapshot_rows
      JOIN users ON users.id = snapshot_rows.user_id
      WHERE snapshot_rows.snapshot_id = ?
      ORDER BY snapshot_rows.position ASC
    `).all(snapshot.id).map((row) => {
      const { userState, ...publicRow } = row;
      return { ...publicRow, pseudonym: publicPseudonym(row.pseudonym, row.position, userState === 'closed') };
    }) : [];
    const userPayout = database.prepare(`
      SELECT state AS status, reason, amount_cents AS rewardCents, position
      FROM contest_payouts WHERE contest_id = ? AND user_id = ?
      ORDER BY rowid DESC LIMIT 1
    `).get(contest.id, userId) ?? null;
    return { ...contestView(contest), rows, userPayout };
  });
}

export function getAdminLeaderboardOverview(database, now = Date.now(), reviewerUserId = null) {
  const current = currentContestRow(database);
  const history = database.prepare("SELECT * FROM leaderboard_contests WHERE phase = 'finalized' ORDER BY cycle_number DESC").all();
  const currentRows = current ? orderedParticipants(database, current.id).map((row, index) => ({
    position: index + 1,
    userId: row.user_id,
    pseudonym: safePseudonym(row, index + 1),
    validatedAds: row.validated_video_ads,
    rewardCents: getPrizeForRank(index + 1),
  })) : [];
  const disputes = database.prepare(`
    SELECT disputes.id, disputes.public_reference AS reference, disputes.contest_id AS contestId,
      contests.cycle_number AS cycleNumber, disputes.user_id AS userId,
      COALESCE(NULLIF(users.pseudonym, ''), 'Membre sans pseudo') AS pseudonym,
      disputes.category, disputes.message, disputes.state, disputes.resolution,
      disputes.created_at AS createdAt, disputes.resolved_at AS resolvedAt
    FROM contest_disputes AS disputes
    JOIN leaderboard_contests AS contests ON contests.id = disputes.contest_id
    JOIN users ON users.id = disputes.user_id
    ORDER BY disputes.created_at DESC LIMIT 100
  `).all();
  const payouts = database.prepare(`
    SELECT payouts.id, payouts.contest_id AS contestId, contests.cycle_number AS cycleNumber,
      payouts.user_id AS userId, payouts.position, payouts.amount_cents AS amountCents,
      payouts.state, payouts.reason, payouts.created_at AS createdAt,
      COALESCE(NULLIF(users.pseudonym, ''), 'Membre sans pseudo') AS pseudonym
    FROM contest_payouts AS payouts
    JOIN leaderboard_contests AS contests ON contests.id = payouts.contest_id
    JOIN users ON users.id = payouts.user_id
    ORDER BY contests.cycle_number DESC, payouts.position ASC LIMIT 300
  `).all();
  const approvedProviderCount = database.prepare("SELECT COUNT(*) AS count FROM advertising_providers WHERE state = 'approved'").get().count;
  const acceptedVideoEvents = current
    ? database.prepare(`
      SELECT COUNT(*) AS count FROM contest_ad_events AS events
      WHERE events.contest_id = ? AND events.state = 'accepted' AND events.kind = 'video_ad'
        AND NOT EXISTS (SELECT 1 FROM contest_counter_adjustments WHERE source_event_id = events.id)
        AND NOT EXISTS (SELECT 1 FROM contest_ad_event_reversals WHERE source_event_id = events.id)
    `).get(current.id).count
    : 0;
  const videoAdStates = { started: 0, completed: 0, validated: 0, rejected: 0, cancelled: 0 };
  for (const row of database.prepare('SELECT state, COUNT(*) AS count FROM video_ad_attempts GROUP BY state').all()) {
    if (Object.hasOwn(videoAdStates, row.state)) videoAdStates[row.state] = row.count;
  }
  const revenue = { estimatedCents: 0, confirmedCents: 0, collectedCents: 0, otherCurrencyEntryCount: 0 };
  const revenueRows = database.prepare(`
    SELECT stage, currency_code AS currencyCode, SUM(amount_minor_units) AS amountMinorUnits, COUNT(*) AS entryCount
    FROM video_ad_revenue_entries WHERE stage IN ('estimated', 'confirmed')
    GROUP BY stage, currency_code
  `).all();
  for (const row of revenueRows) {
    if (row.currencyCode !== 'EUR') {
      revenue.otherCurrencyEntryCount += row.entryCount;
      continue;
    }
    const key = row.stage === 'estimated' ? 'estimatedCents' : 'confirmedCents';
    revenue[key] = row.amountMinorUnits ?? 0;
  }
  const cycleCollectedCents = database.prepare(`
    SELECT COALESCE(SUM(reconciliations.amount_cents), 0) AS amountCents
    FROM contest_financial_reconciliations AS reconciliations
    JOIN contest_financial_evidence AS evidence
      ON evidence.reconciliation_id = reconciliations.id
     AND evidence.revision = (
       SELECT MAX(latest.revision) FROM contest_financial_evidence AS latest
       WHERE latest.reconciliation_id = reconciliations.id
     )
    JOIN contest_financial_reconciliation_reviews AS reviews
      ON reviews.evidence_id = evidence.id AND reviews.decision = 'approved'
    WHERE reconciliations.currency_code = 'EUR'
  `).get().amountCents;
  const poolCollectedCents = database.prepare(`
    SELECT COALESCE(SUM(reconciliations.amount_cents), 0) AS amountCents
    FROM contest_funding_pool_reconciliations AS reconciliations
    JOIN contest_funding_pool_evidence AS evidence
      ON evidence.reconciliation_id = reconciliations.id
     AND evidence.revision = (
       SELECT MAX(latest.revision) FROM contest_funding_pool_evidence AS latest
       WHERE latest.reconciliation_id = reconciliations.id
     )
    JOIN contest_funding_pool_reviews AS reviews
      ON reviews.evidence_id = evidence.id AND reviews.decision = 'approved'
    WHERE reconciliations.currency_code = 'EUR'
  `).get().amountCents;
  revenue.collectedCents = cycleCollectedCents + poolCollectedCents;

  const unresolvedDisputeCount = current
    ? database.prepare("SELECT COUNT(*) AS count FROM contest_disputes WHERE contest_id = ? AND state IN ('open', 'investigating')").get(current.id).count
    : 0;
  const eligibleParticipantCount = current
    ? database.prepare('SELECT COUNT(*) AS count FROM contest_participants WHERE contest_id = ? AND validated_video_ads > 0').get(current.id).count
    : 0;
  let finalizationReview = null;
  let canApproveFinalization = false;
  let finalizationReviewerConflict = false;
  if (current?.phase === 'provisional') {
    const snapshot = database.prepare(`
      SELECT id FROM leaderboard_snapshots WHERE contest_id = ? AND kind = 'provisional'
      ORDER BY revision DESC LIMIT 1
    `).get(current.id);
    if (snapshot) {
      finalizationReview = database.prepare(`
        SELECT reviews.decision, reviews.reason, reviews.reviewed_at AS reviewedAt,
          COALESCE(NULLIF(users.pseudonym, ''), 'Administrateur') AS reviewer
        FROM contest_finalization_reviews AS reviews
        JOIN users ON users.id = reviews.reviewer_user_id
        WHERE reviews.contest_id = ? AND reviews.provisional_snapshot_id = ?
        ORDER BY reviews.reviewed_at DESC, reviews.id DESC LIMIT 1
      `).get(current.id, snapshot.id) ?? null;
      const snapshotRowCount = database.prepare('SELECT COUNT(*) AS count FROM leaderboard_snapshot_rows WHERE snapshot_id = ?').get(snapshot.id).count;
      canApproveFinalization = Date.parse(current.review_ends_at) <= now
        && unresolvedDisputeCount === 0
        && eligibleParticipantCount >= TOP_RANK_COUNT
        && snapshotRowCount === TOP_RANK_COUNT
        && finalizationReview?.decision !== 'approved';
      finalizationReviewerConflict = reviewerUserId
        ? administratorHandledContestDispute(database, current.id, reviewerUserId)
        : false;
    }
  }
  const canCurrentReviewerApproveFinalization = reviewerUserId
    ? canApproveFinalization && !finalizationReviewerConflict
    : canApproveFinalization;
  const currentBudget = current
    ? database.prepare('SELECT budget_required_cents AS requiredCents FROM contest_funding WHERE contest_id = ?').get(current.id)
    : null;
  const currentVerifiedFunding = current && currentBudget
    ? getVerifiedFundingSummary(database, current.id, currentBudget.requiredCents)
    : null;
  const currentFunding = currentVerifiedFunding ? {
    requiredCents: currentVerifiedFunding.requiredCents,
    verifiedCents: currentVerifiedFunding.collectedCents,
    availableCents: currentVerifiedFunding.availableCents,
    reservedCents: currentVerifiedFunding.allocatedCents,
    cycleReservedCents: currentVerifiedFunding.reservedCents,
  } : null;

  return {
    current: contestView(current),
    rows: currentRows,
    history: history.map(contestView),
    disputes,
    payouts,
    approvedProviderCount,
    acceptedVideoEvents,
    videoAdStates,
    revenue,
    unresolvedDisputeCount,
    eligibleParticipantCount,
    finalizationReview,
    canApproveFinalization,
    canCurrentReviewerApproveFinalization,
    finalizationReviewerConflict,
    currentFunding,
  };
}

export function getAdminRecentEvents(database, limit = 100) {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  return database.prepare(`
    SELECT * FROM (
      SELECT lifecycle.id, attempts.counted_event_id AS correctionEventId,
        attempts.contest_id AS contestId, contests.cycle_number AS cycleNumber,
        attempts.user_id AS userId,
        COALESCE(NULLIF(users.pseudonym, ''), 'Membre sans pseudo') AS pseudonym,
        providers.display_name AS provider,
        substr(COALESCE(lifecycle.external_event_id, attempts.external_attempt_id), 1, 80) AS externalEventIdPreview,
        'video_ad' AS kind, lifecycle.state,
        attempts.completed_at AS completedAt, lifecycle.provider_confirmed_at AS providerConfirmedAt,
        lifecycle.signature_verified_at AS signatureVerifiedAt,
        (SELECT accepted_at FROM contest_ad_events WHERE id = attempts.counted_event_id) AS acceptedAt,
        lifecycle.rejection_code AS rejectionCode, lifecycle.received_at AS receivedAt,
        CASE WHEN attempts.counted_event_id IS NOT NULL AND (
          EXISTS (SELECT 1 FROM contest_counter_adjustments WHERE source_event_id = attempts.counted_event_id)
          OR EXISTS (SELECT 1 FROM contest_ad_event_reversals WHERE source_event_id = attempts.counted_event_id)
        ) THEN 1 ELSE 0 END AS corrected,
        CASE WHEN lifecycle.state = 'cancelled' AND attempts.counted_event_id IS NOT NULL AND (
          EXISTS (
            SELECT 1 FROM audit_log AS review_flags
            WHERE review_flags.action = 'contest.provider_cancellation_requires_human_review'
              AND review_flags.target_kind = 'video_ad_event'
              AND review_flags.target_id = attempts.counted_event_id
          ) OR (contests.phase = 'finalized'
            AND NOT EXISTS (SELECT 1 FROM contest_counter_adjustments WHERE source_event_id = attempts.counted_event_id)
            AND NOT EXISTS (SELECT 1 FROM contest_ad_event_reversals WHERE source_event_id = attempts.counted_event_id))
        ) THEN 1 ELSE 0 END AS requiresHumanReview,
        (SELECT review_flags.reason FROM audit_log AS review_flags
         WHERE lifecycle.state = 'cancelled'
           AND review_flags.action = 'contest.provider_cancellation_requires_human_review'
           AND review_flags.target_kind = 'video_ad_event'
           AND review_flags.target_id = attempts.counted_event_id
         ORDER BY review_flags.created_at DESC, review_flags.id DESC LIMIT 1) AS humanReviewReason
      FROM video_ad_lifecycle_events AS lifecycle
      JOIN video_ad_attempts AS attempts ON attempts.id = lifecycle.attempt_id
      LEFT JOIN leaderboard_contests AS contests ON contests.id = attempts.contest_id
      JOIN users ON users.id = attempts.user_id
      JOIN advertising_providers AS providers ON providers.id = lifecycle.provider_id

      UNION ALL

      SELECT events.id, events.id AS correctionEventId,
        events.contest_id AS contestId, contests.cycle_number AS cycleNumber,
        events.user_id AS userId,
        COALESCE(NULLIF(users.pseudonym, ''), 'Membre sans pseudo') AS pseudonym,
        providers.display_name AS provider,
        substr(events.external_event_id, 1, 80) AS externalEventIdPreview,
        'video_ad' AS kind,
        CASE events.state WHEN 'accepted' THEN 'validated' ELSE 'rejected' END AS state,
        events.completed_at AS completedAt, events.provider_confirmed_at AS providerConfirmedAt,
        events.signature_verified_at AS signatureVerifiedAt, events.accepted_at AS acceptedAt,
        events.rejection_code AS rejectionCode, events.received_at AS receivedAt,
        CASE WHEN EXISTS (SELECT 1 FROM contest_counter_adjustments WHERE source_event_id = events.id)
          OR EXISTS (SELECT 1 FROM contest_ad_event_reversals WHERE source_event_id = events.id) THEN 1 ELSE 0 END AS corrected,
        0 AS requiresHumanReview,
        NULL AS humanReviewReason
      FROM contest_ad_events AS events
      JOIN leaderboard_contests AS contests ON contests.id = events.contest_id
      JOIN users ON users.id = events.user_id
      JOIN advertising_providers AS providers ON providers.id = events.provider_id
      WHERE events.kind = 'video_ad'
        AND NOT EXISTS (SELECT 1 FROM video_ad_attempts WHERE counted_event_id = events.id)
    ) AS lifecycle
    ORDER BY receivedAt DESC, id DESC
    LIMIT ?
  `).all(safeLimit);
}

export function createDispute(database, { userId, contestId, category, message, requestId, now = Date.now }) {
  if (typeof category !== 'string' || category.trim().length < 1 || category.trim().length > 60) {
    const error = new Error('Catégorie invalide.'); error.code = 'INVALID_DISPUTE'; throw error;
  }
  if (typeof message !== 'string' || message.trim().length < 5 || message.trim().length > 2_000) {
    const error = new Error('Le message doit contenir entre 5 et 2 000 caractères.'); error.code = 'INVALID_DISPUTE'; throw error;
  }
  return database.transaction(() => {
    // Resolve the clock only after BEGIN IMMEDIATE has serialized this write
    // against contest finalization; a request waiting on the SQLite lock must
    // not keep using a timestamp captured before the review deadline.
    const currentTime = typeof now === 'function' ? now() : now;
    const contest = database.prepare("SELECT id, phase, cycle_number, review_ends_at FROM leaderboard_contests WHERE id = ?").get(contestId);
    const reviewEndsAt = parseReviewEndsAt(contest?.review_ends_at);
    if (!contest || contest.phase !== 'provisional' || !Number.isFinite(reviewEndsAt)
      || !Number.isFinite(currentTime) || currentTime >= reviewEndsAt) {
      const error = new Error('Une contestation n’est disponible que pendant la fenêtre de revue provisoire.');
      error.code = 'DISPUTE_WINDOW_CLOSED';
      throw error;
    }
    const participant = database.prepare("SELECT 1 FROM contest_participants WHERE contest_id = ? AND user_id = ? AND validated_video_ads > 0").get(contestId, userId);
    if (!participant) {
      const error = new Error('Aucune activité n’est associée à ce compte dans ce cycle.');
      error.code = 'NO_CONTEST_ACTIVITY';
      throw error;
    }
    const id = randomUUID();
    const publicReference = `TC-${contest.cycle_number}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const createdAt = new Date(currentTime).toISOString();
    database.prepare(`
      INSERT INTO contest_disputes (id, public_reference, contest_id, user_id, category, message, state, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'open', ?)
    `).run(id, publicReference, contestId, userId, category.trim(), message.trim(), createdAt);
    appendAudit(database, {
      actorUserId: userId,
      action: 'contest.dispute_opened',
      targetKind: 'dispute',
      targetId: id,
      reason: 'Contestataire inscrit; message conservé dans la table dédiée, sans pièces jointes.',
      requestId,
    });
    return { id, reference: publicReference, state: 'open', createdAt };
  }).immediate();
}

export function resolveDispute(database, { disputeId, state, resolution, actorUserId, requestId }) {
  if (!['investigating', 'resolved', 'rejected'].includes(state) || typeof resolution !== 'string' || resolution.trim().length < 5 || resolution.trim().length > 240) {
    const error = new Error('État ou motif de résolution invalide.'); error.code = 'INVALID_DISPUTE'; throw error;
  }
  return database.transaction(() => {
    const dispute = database.prepare('SELECT id, contest_id, state FROM contest_disputes WHERE id = ?').get(disputeId);
    if (!dispute || ['resolved', 'rejected'].includes(dispute.state)) {
      const error = new Error('Cette contestation n’est pas modifiable.'); error.code = 'DISPUTE_NOT_OPEN'; throw error;
    }
    const resolvedAt = ['resolved', 'rejected'].includes(state) ? new Date().toISOString() : null;
    database.prepare(`
      UPDATE contest_disputes SET state = ?, resolution = ?, assigned_to_user_id = ?, resolved_at = ? WHERE id = ?
    `).run(state, resolution.trim(), actorUserId, resolvedAt, disputeId);
    appendAudit(database, {
      actorUserId,
      action: `contest.dispute_${state}`,
      targetKind: 'dispute',
      targetId: disputeId,
      reason: resolution.trim(),
      requestId,
    });
    return { id: disputeId, state, resolution: resolution.trim(), resolvedAt };
  }).immediate();
}

export function getPayloadDigest(value) {
  return createHash('sha256').update(value).digest('hex');
}
