import { randomUUID } from 'node:crypto';
import { appendAudit } from './audit.mjs';

const SHA256 = /^[a-f0-9]{64}$/;
const CURRENCY = /^[A-Z]{3}$/;

function serviceError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function requiredText(value, min, max, code, label) {
  if (typeof value !== 'string') throw serviceError(code, `${label} doit être du texte.`);
  const normalized = value.trim();
  if (normalized.length < min || normalized.length > max || /[\u0000-\u001f\u007f]/.test(normalized)) {
    throw serviceError(code, `${label} doit contenir entre ${min} et ${max} caractères sans caractère de contrôle.`);
  }
  return normalized;
}

function requiredIdentifier(value, label) {
  return requiredText(value, 1, 200, 'INVALID_INPUT', label);
}

function requireActiveAdmin(database, userId) {
  const user = database.prepare("SELECT id FROM users WHERE id = ? AND role = 'admin' AND state = 'active'").get(userId);
  if (!user) throw serviceError('ADMIN_REQUIRED', 'Un administrateur actif est requis.');
  return user;
}

function amountIsSafe(value, minimum = 1) {
  return Number.isSafeInteger(value) && value >= minimum;
}

function reconciliationRows(database, contestId = null) {
  const sql = `
    SELECT reconciliations.id, reconciliations.contest_id AS contestId,
      contests.cycle_number AS cycleNumber, reconciliations.provider_id AS providerId,
      providers.display_name AS provider, reconciliations.amount_cents AS amountCents,
      reconciliations.currency_code AS currencyCode,
      reconciliations.external_reference AS externalReference,
      reconciliations.idempotency_key AS idempotencyKey,
      reconciliations.submitted_by_user_id AS submittedByUserId,
      COALESCE(NULLIF(submitters.pseudonym, ''), submitters.email) AS submittedBy,
      reconciliations.submitted_at AS submittedAt,
      evidence.id AS evidenceId, evidence.revision AS evidenceRevision,
      evidence.evidence_reference AS evidenceReference, evidence.evidence_sha256 AS evidenceSha256,
      evidence.revision_reason AS evidenceRevisionReason,
      evidence.submitted_by_user_id AS evidenceSubmittedByUserId,
      COALESCE(NULLIF(evidence_submitters.pseudonym, ''), evidence_submitters.email) AS evidenceSubmittedBy,
      evidence.submitted_at AS evidenceSubmittedAt,
      reviews.decision, reviews.reason AS reviewReason,
      reviews.reviewer_user_id AS reviewerUserId,
      COALESCE(NULLIF(reviewers.pseudonym, ''), reviewers.email) AS reviewer,
      reviews.reviewed_at AS reviewedAt,
      COALESCE((
        SELECT SUM(reversals.amount_cents)
        FROM financial_receipt_reversals AS reversals
        JOIN financial_receipt_reversal_reviews AS reversal_reviews
          ON reversal_reviews.reversal_id = reversals.id AND reversal_reviews.decision = 'approved'
        WHERE reversals.source_kind = 'cycle'
          AND reversals.cycle_reconciliation_id = reconciliations.id
      ), 0) AS reversedCents,
      COALESCE((
        SELECT SUM(reversals.amount_cents)
        FROM financial_receipt_reversals AS reversals
        LEFT JOIN financial_receipt_reversal_reviews AS reversal_reviews
          ON reversal_reviews.reversal_id = reversals.id
        WHERE reversals.source_kind = 'cycle'
          AND reversals.cycle_reconciliation_id = reconciliations.id
          AND reversal_reviews.decision IS NULL
      ), 0) AS pendingReversalCents
    FROM contest_financial_reconciliations AS reconciliations
    JOIN leaderboard_contests AS contests ON contests.id = reconciliations.contest_id
    JOIN advertising_providers AS providers ON providers.id = reconciliations.provider_id
    JOIN users AS submitters ON submitters.id = reconciliations.submitted_by_user_id
    JOIN contest_financial_evidence AS evidence
      ON evidence.reconciliation_id = reconciliations.id
     AND evidence.revision = (
       SELECT MAX(latest.revision) FROM contest_financial_evidence AS latest
       WHERE latest.reconciliation_id = reconciliations.id
     )
    JOIN users AS evidence_submitters ON evidence_submitters.id = evidence.submitted_by_user_id
    LEFT JOIN contest_financial_reconciliation_reviews AS reviews ON reviews.evidence_id = evidence.id
    LEFT JOIN users AS reviewers ON reviewers.id = reviews.reviewer_user_id
    WHERE (? IS NULL OR reconciliations.contest_id = ?)
    ORDER BY reconciliations.submitted_at DESC, reconciliations.id DESC
  `;
  return database.prepare(sql).all(contestId, contestId).map((row) => ({
    ...row,
    netAmountCents: row.amountCents - row.reversedCents,
  }));
}

function approvedReconciliationBalances(database, contestId) {
  return database.prepare(`
    SELECT reconciliations.id, reconciliations.amount_cents AS grossAmountCents,
      reconciliations.provider_id AS providerId,
      reconciliations.external_reference AS externalReference,
      reconciliations.submitted_at AS submittedAt,
      COALESCE(SUM(allocations.amount_cents), 0) AS allocatedCents,
      COALESCE((
        SELECT SUM(reversals.amount_cents)
        FROM financial_receipt_reversals AS reversals
        JOIN financial_receipt_reversal_reviews AS reversal_reviews
          ON reversal_reviews.reversal_id = reversals.id AND reversal_reviews.decision = 'approved'
        WHERE reversals.source_kind = 'cycle'
          AND reversals.cycle_reconciliation_id = reconciliations.id
      ), 0) AS reversedCents,
      COALESCE((
        SELECT SUM(reversals.amount_cents)
        FROM financial_receipt_reversals AS reversals
        LEFT JOIN financial_receipt_reversal_reviews AS reversal_reviews
          ON reversal_reviews.reversal_id = reversals.id
        WHERE reversals.source_kind = 'cycle'
          AND reversals.cycle_reconciliation_id = reconciliations.id
          AND reversal_reviews.decision IS NULL
      ), 0) AS pendingReversalCents
    FROM contest_financial_reconciliations AS reconciliations
    JOIN contest_financial_evidence AS evidence
      ON evidence.reconciliation_id = reconciliations.id
     AND evidence.revision = (
       SELECT MAX(latest.revision) FROM contest_financial_evidence AS latest
       WHERE latest.reconciliation_id = reconciliations.id
     )
    JOIN contest_financial_reconciliation_reviews AS reviews
      ON reviews.evidence_id = evidence.id AND reviews.decision = 'approved'
    LEFT JOIN contest_reward_funding_allocations AS allocations
      ON allocations.reconciliation_id = reconciliations.id
    WHERE reconciliations.contest_id = ? AND reconciliations.currency_code = 'EUR'
    GROUP BY reconciliations.id
    ORDER BY reconciliations.submitted_at ASC, reconciliations.id ASC
  `).all(contestId).map((row) => {
    const amountCents = row.grossAmountCents - row.reversedCents;
    return {
      ...row,
      amountCents,
      availableCents: amountCents - row.allocatedCents - row.pendingReversalCents,
      shortfallCents: Math.max(0, row.allocatedCents + row.pendingReversalCents - amountCents),
    };
  });
}

function approvedFundingPoolBalances(database) {
  return database.prepare(`
    SELECT reconciliations.id, reconciliations.provider_id AS providerId,
      providers.display_name AS provider, reconciliations.amount_cents AS amountCents,
      reconciliations.external_reference AS externalReference,
      reconciliations.submitted_at AS submittedAt, evidence.id AS evidenceId,
      COALESCE(SUM(reservations.amount_cents), 0) AS reservedCents,
      COALESCE((
        SELECT SUM(reversals.amount_cents)
        FROM financial_receipt_reversals AS reversals
        JOIN financial_receipt_reversal_reviews AS reversal_reviews
          ON reversal_reviews.reversal_id = reversals.id AND reversal_reviews.decision = 'approved'
        WHERE reversals.source_kind = 'funding_pool'
          AND reversals.funding_pool_reconciliation_id = reconciliations.id
      ), 0) AS reversedCents,
      COALESCE((
        SELECT SUM(reversals.amount_cents)
        FROM financial_receipt_reversals AS reversals
        LEFT JOIN financial_receipt_reversal_reviews AS reversal_reviews
          ON reversal_reviews.reversal_id = reversals.id
        WHERE reversals.source_kind = 'funding_pool'
          AND reversals.funding_pool_reconciliation_id = reconciliations.id
          AND reversal_reviews.decision IS NULL
      ), 0) AS pendingReversalCents
    FROM contest_funding_pool_reconciliations AS reconciliations
    JOIN advertising_providers AS providers ON providers.id = reconciliations.provider_id
    JOIN contest_funding_pool_evidence AS evidence
      ON evidence.reconciliation_id = reconciliations.id
     AND evidence.revision = (
       SELECT MAX(latest.revision) FROM contest_funding_pool_evidence AS latest
       WHERE latest.reconciliation_id = reconciliations.id
     )
    JOIN contest_funding_pool_reviews AS reviews
      ON reviews.evidence_id = evidence.id AND reviews.decision = 'approved'
    LEFT JOIN contest_cycle_funding_reservations AS reservations
      ON reservations.reconciliation_id = reconciliations.id
    WHERE reconciliations.currency_code = 'EUR'
    GROUP BY reconciliations.id
    ORDER BY reconciliations.submitted_at ASC, reconciliations.id ASC
  `).all().map((row) => {
    const netAmountCents = row.amountCents - row.reversedCents;
    const usableAmountCents = netAmountCents - row.pendingReversalCents;
    const approvedShortfallCents = Math.max(0, row.reservedCents - netAmountCents);
    const pendingExposureCents = Math.max(0, row.reservedCents - usableAmountCents) - approvedShortfallCents;
    return {
      ...row,
      netAmountCents,
      usableAmountCents,
      availableCents: usableAmountCents - row.reservedCents,
      approvedShortfallCents,
      pendingExposureCents: Math.max(0, pendingExposureCents),
    };
  });
}

export function getVerifiedFundingPoolSummary(database, requiredCents = 346_500) {
  const rows = approvedFundingPoolBalances(database);
  const collectedCents = rows.reduce((sum, row) => sum + row.netAmountCents, 0);
  const reservedCents = rows.reduce((sum, row) => sum + row.reservedCents, 0);
  const pendingReversalCents = rows.reduce((sum, row) => sum + row.pendingReversalCents, 0);
  const availableCents = collectedCents - reservedCents - pendingReversalCents;
  const reservationShortfallCents = rows.reduce((sum, row) => sum + row.approvedShortfallCents, 0);
  const pendingReservationExposureCents = rows.reduce((sum, row) => sum + row.pendingExposureCents, 0);
  const canStartCycle = availableCents >= requiredCents
    && reservationShortfallCents === 0 && pendingReservationExposureCents === 0;
  return {
    requiredCents,
    grossCollectedCents: rows.reduce((sum, row) => sum + row.amountCents, 0),
    reversedCents: rows.reduce((sum, row) => sum + row.reversedCents, 0),
    collectedCents,
    reservedCents,
    pendingReversalCents,
    availableCents,
    reservationShortfallCents,
    pendingReservationExposureCents,
    reconciliationCount: rows.length,
    canStartCycle,
  };
}

export function planVerifiedCycleFunding(database, requiredCents = 346_500) {
  if (!amountIsSafe(requiredCents)) throw serviceError('INVALID_RECONCILIATION_AMOUNT', 'Le budget requis doit être positif et exprimé en centimes entiers.');
  const poolSummary = getVerifiedFundingPoolSummary(database, requiredCents);
  const rows = approvedFundingPoolBalances(database).filter((row) => row.availableCents > 0);
  let remaining = requiredCents;
  const allocations = [];
  for (const row of rows) {
    if (remaining <= 0) break;
    const amountCents = Math.min(row.availableCents, remaining);
    allocations.push({ reconciliationId: row.id, externalReference: row.externalReference, amountCents });
    remaining -= amountCents;
  }
  return {
    requiredCents,
    availableCents: poolSummary.availableCents,
    reservationShortfallCents: poolSummary.reservationShortfallCents,
    pendingReservationExposureCents: poolSummary.pendingReservationExposureCents,
    allocations,
    sufficient: poolSummary.canStartCycle && remaining === 0,
  };
}

export function reserveVerifiedCycleFunding(database, {
  contestId, actorUserId = null, requestId = 'system-cycle-funding-reservation', now = Date.now(),
}) {
  contestId = requiredIdentifier(contestId, 'L’identifiant du cycle');
  if (actorUserId !== null) actorUserId = requiredIdentifier(actorUserId, 'L’identifiant de l’administrateur');
  const contest = database.prepare("SELECT id, phase FROM leaderboard_contests WHERE id = ?").get(contestId);
  const funding = database.prepare('SELECT budget_required_cents AS requiredCents FROM contest_funding WHERE contest_id = ?').get(contestId);
  if (!contest || contest.phase !== 'active' || !funding) {
    throw serviceError('FUNDING_INVARIANT_BROKEN', 'Une réservation de démarrage exige un cycle actif et son budget fixe.');
  }
  if (actorUserId) requireActiveAdmin(database, actorUserId);

  const existing = database.prepare(`
    SELECT COALESCE(SUM(amount_cents), 0) AS amountCents
    FROM contest_cycle_funding_reservations WHERE contest_id = ?
  `).get(contestId).amountCents;
  if (existing > 0) {
    if (existing !== funding.requiredCents) throw serviceError('FUNDING_INVARIANT_BROKEN', 'La réservation existante ne correspond pas au budget fixe du cycle.');
    return { contestId, requiredCents: funding.requiredCents, reservedCents: existing, created: false };
  }

  const plan = planVerifiedCycleFunding(database, funding.requiredCents);
  if (!plan.sufficient) {
    throw serviceError('INSUFFICIENT_VERIFIED_FUNDS', `Le cycle n’a pas été ouvert : ${funding.requiredCents} centimes EUR vérifiés et disponibles sont requis; ${plan.availableCents} centimes sont disponibles.`);
  }
  const timestamp = new Date(now).toISOString();
  const insertReservation = database.prepare(`
    INSERT INTO contest_cycle_funding_reservations (
      id, contest_id, reconciliation_id, amount_cents, idempotency_key,
      reserved_by_user_id, request_id, reserved_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const allocation of plan.allocations) {
    const id = randomUUID();
    insertReservation.run(
      id, contestId, allocation.reconciliationId, allocation.amountCents,
      `cycle-funding:${contestId}:${allocation.reconciliationId}`,
      actorUserId, requestId, timestamp,
    );
    appendAudit(database, {
      actorUserId, action: 'finance.cycle_funding_reserved',
      targetKind: 'contest', targetId: contestId,
      reason: `${allocation.amountCents} centimes réservés depuis le pool global vérifié (${allocation.externalReference}).`,
      requestId,
    });
  }
  return { contestId, requiredCents: funding.requiredCents, reservedCents: funding.requiredCents, created: true };
}

function approvedCycleFundingReservationBalances(database, contestId) {
  return database.prepare(`
    SELECT reservations.id AS reservationId,
      reconciliations.id AS reconciliationId,
      reconciliations.provider_id AS providerId, providers.display_name AS provider,
      reconciliations.external_reference AS externalReference,
      reservations.amount_cents AS reservedCents,
      COALESCE(SUM(allocations.amount_cents), 0) AS allocatedCents,
      reconciliations.amount_cents AS grossAmountCents,
      COALESCE((
        SELECT SUM(reversals.amount_cents)
        FROM financial_receipt_reversals AS reversals
        JOIN financial_receipt_reversal_reviews AS reversal_reviews
          ON reversal_reviews.reversal_id = reversals.id AND reversal_reviews.decision = 'approved'
        WHERE reversals.source_kind = 'funding_pool'
          AND reversals.funding_pool_reconciliation_id = reconciliations.id
      ), 0) AS reversedCents,
      COALESCE((
        SELECT SUM(reversals.amount_cents)
        FROM financial_receipt_reversals AS reversals
        LEFT JOIN financial_receipt_reversal_reviews AS reversal_reviews
          ON reversal_reviews.reversal_id = reversals.id
        WHERE reversals.source_kind = 'funding_pool'
          AND reversals.funding_pool_reconciliation_id = reconciliations.id
          AND reversal_reviews.decision IS NULL
      ), 0) AS pendingReversalCents,
      COALESCE((
        SELECT SUM(earlier.amount_cents)
        FROM contest_cycle_funding_reservations AS earlier
        WHERE earlier.reconciliation_id = reconciliations.id
          AND (earlier.reserved_at < reservations.reserved_at
            OR (earlier.reserved_at = reservations.reserved_at AND earlier.id < reservations.id))
      ), 0) AS earlierReservedCents
    FROM contest_cycle_funding_reservations AS reservations
    JOIN contest_funding_pool_reconciliations AS reconciliations
      ON reconciliations.id = reservations.reconciliation_id
    JOIN advertising_providers AS providers ON providers.id = reconciliations.provider_id
    JOIN contest_funding_pool_evidence AS evidence
      ON evidence.reconciliation_id = reconciliations.id
     AND evidence.revision = (
       SELECT MAX(latest.revision) FROM contest_funding_pool_evidence AS latest
       WHERE latest.reconciliation_id = reconciliations.id
     )
    JOIN contest_funding_pool_reviews AS reviews
      ON reviews.evidence_id = evidence.id AND reviews.decision = 'approved'
    LEFT JOIN contest_cycle_funding_payout_allocations AS allocations
      ON allocations.reservation_id = reservations.id
    WHERE reservations.contest_id = ?
    GROUP BY reservations.id
    ORDER BY reservations.reserved_at ASC, reservations.id ASC
  `).all(contestId).map((row) => {
    const approvedReceiptCents = row.grossAmountCents - row.reversedCents;
    const usableReceiptCents = approvedReceiptCents - row.pendingReversalCents;
    const coveredCents = Math.max(0, Math.min(row.reservedCents, approvedReceiptCents - row.earlierReservedCents));
    const usableCoveredCents = Math.max(0, Math.min(row.reservedCents, usableReceiptCents - row.earlierReservedCents));
    return {
      ...row,
      amountCents: row.reservedCents,
      coveredCents,
      usableCoveredCents,
      shortfallCents: row.reservedCents - coveredCents,
      availableCents: usableCoveredCents - row.allocatedCents,
    };
  });
}

export function getVerifiedFundingSummary(database, contestId, requiredCents = 346_500) {
  const cycleRows = approvedReconciliationBalances(database, contestId);
  const poolRows = approvedCycleFundingReservationBalances(database, contestId);
  const collectedCents = cycleRows.reduce((sum, row) => sum + row.amountCents, 0)
    + poolRows.reduce((sum, row) => sum + row.coveredCents, 0);
  const allocatedCents = cycleRows.reduce((sum, row) => sum + (row.allocatedCents ?? 0), 0)
    + poolRows.reduce((sum, row) => sum + (row.allocatedCents ?? 0), 0);
  const pendingReversalCents = database.prepare(`
    SELECT COALESCE(SUM(reversals.amount_cents), 0) AS amountCents
    FROM financial_receipt_reversals AS reversals
    LEFT JOIN financial_receipt_reversal_reviews AS reversal_reviews
      ON reversal_reviews.reversal_id = reversals.id
    WHERE reversal_reviews.decision IS NULL AND (
      (reversals.source_kind = 'cycle' AND reversals.cycle_reconciliation_id IN (
        SELECT id FROM contest_financial_reconciliations WHERE contest_id = ?
      ))
      OR (reversals.source_kind = 'funding_pool' AND reversals.funding_pool_reconciliation_id IN (
        SELECT DISTINCT reconciliation_id FROM contest_cycle_funding_reservations WHERE contest_id = ?
      ))
    )
  `).get(contestId, contestId).amountCents;
  const reservationShortfallCents = poolRows.reduce((sum, row) => sum + row.shortfallCents, 0);
  const allocatedShortfallCents = cycleRows.reduce((sum, row) => sum + row.shortfallCents, 0)
    + poolRows.reduce((sum, row) => sum + Math.max(0, row.allocatedCents - row.coveredCents), 0);
  const availableCents = cycleRows.reduce((sum, row) => sum + row.availableCents, 0)
    + poolRows.reduce((sum, row) => sum + row.availableCents, 0);
  return {
    requiredCents,
    collectedCents,
    allocatedCents,
    availableCents,
    reservedCents: poolRows.reduce((sum, row) => sum + row.reservedCents, 0),
    pendingReversalCents,
    reservationShortfallCents,
    allocatedShortfallCents,
    reconciliationCount: cycleRows.length + poolRows.length,
  };
}

function fundingPoolReconciliationRows(database) {
  return database.prepare(`
    SELECT reconciliations.id, reconciliations.provider_id AS providerId,
      providers.display_name AS provider, reconciliations.amount_cents AS amountCents,
      reconciliations.currency_code AS currencyCode,
      reconciliations.external_reference AS externalReference,
      reconciliations.idempotency_key AS idempotencyKey,
      reconciliations.submitted_by_user_id AS submittedByUserId,
      COALESCE(NULLIF(submitters.pseudonym, ''), submitters.email) AS submittedBy,
      reconciliations.submitted_at AS submittedAt,
      evidence.id AS evidenceId, evidence.revision AS evidenceRevision,
      evidence.evidence_reference AS evidenceReference, evidence.evidence_sha256 AS evidenceSha256,
      evidence.revision_reason AS evidenceRevisionReason,
      evidence.submitted_by_user_id AS evidenceSubmittedByUserId,
      COALESCE(NULLIF(evidence_submitters.pseudonym, ''), evidence_submitters.email) AS evidenceSubmittedBy,
      evidence.submitted_at AS evidenceSubmittedAt,
      reviews.decision, reviews.reason AS reviewReason,
      reviews.reviewer_user_id AS reviewerUserId,
      COALESCE(NULLIF(reviewers.pseudonym, ''), reviewers.email) AS reviewer,
      reviews.reviewed_at AS reviewedAt,
      COALESCE(SUM(reservations.amount_cents), 0) AS reservedCents,
      COALESCE((
        SELECT SUM(reversals.amount_cents)
        FROM financial_receipt_reversals AS reversals
        JOIN financial_receipt_reversal_reviews AS reversal_reviews
          ON reversal_reviews.reversal_id = reversals.id AND reversal_reviews.decision = 'approved'
        WHERE reversals.source_kind = 'funding_pool'
          AND reversals.funding_pool_reconciliation_id = reconciliations.id
      ), 0) AS reversedCents,
      COALESCE((
        SELECT SUM(reversals.amount_cents)
        FROM financial_receipt_reversals AS reversals
        LEFT JOIN financial_receipt_reversal_reviews AS reversal_reviews
          ON reversal_reviews.reversal_id = reversals.id
        WHERE reversals.source_kind = 'funding_pool'
          AND reversals.funding_pool_reconciliation_id = reconciliations.id
          AND reversal_reviews.decision IS NULL
      ), 0) AS pendingReversalCents
    FROM contest_funding_pool_reconciliations AS reconciliations
    JOIN advertising_providers AS providers ON providers.id = reconciliations.provider_id
    JOIN users AS submitters ON submitters.id = reconciliations.submitted_by_user_id
    JOIN contest_funding_pool_evidence AS evidence
      ON evidence.reconciliation_id = reconciliations.id
     AND evidence.revision = (
       SELECT MAX(latest.revision) FROM contest_funding_pool_evidence AS latest
       WHERE latest.reconciliation_id = reconciliations.id
     )
    JOIN users AS evidence_submitters ON evidence_submitters.id = evidence.submitted_by_user_id
    LEFT JOIN contest_funding_pool_reviews AS reviews ON reviews.evidence_id = evidence.id
    LEFT JOIN users AS reviewers ON reviewers.id = reviews.reviewer_user_id
    LEFT JOIN contest_cycle_funding_reservations AS reservations
      ON reservations.reconciliation_id = reconciliations.id
    GROUP BY reconciliations.id
    ORDER BY reconciliations.submitted_at DESC, reconciliations.id DESC
  `).all().map((row) => {
    const netAmountCents = row.amountCents - row.reversedCents;
    return {
      ...row,
      netAmountCents,
      availableCents: row.decision === 'approved'
        ? netAmountCents - row.reservedCents - row.pendingReversalCents
        : 0,
    };
  });
}

export function createFundingPoolReconciliation(database, {
  providerId, amountCents, externalReference, idempotencyKey,
  evidenceReference, evidenceSha256, evidenceReason, submittedByUserId, requestId, now = Date.now(),
}) {
  providerId = requiredIdentifier(providerId, 'L’identifiant fournisseur');
  submittedByUserId = requiredIdentifier(submittedByUserId, 'L’identifiant du déposant');
  if (!amountIsSafe(amountCents)) throw serviceError('INVALID_RECONCILIATION_AMOUNT', 'Le rapprochement doit être un montant EUR positif en centimes entiers.');
  const sourceReference = requiredText(externalReference, 1, 200, 'INVALID_RECONCILIATION_REFERENCE', 'La référence de transaction');
  const key = requiredText(idempotencyKey, 1, 200, 'INVALID_IDEMPOTENCY_KEY', 'La clé d’idempotence');
  const proofReference = requiredText(evidenceReference, 1, 500, 'MISSING_FINANCIAL_EVIDENCE', 'La référence de preuve');
  const proofReason = requiredText(evidenceReason, 8, 240, 'MISSING_FINANCIAL_EVIDENCE', 'La note de preuve');
  const digest = typeof evidenceSha256 === 'string' ? evidenceSha256.trim().toLowerCase() : '';
  if (!SHA256.test(digest)) throw serviceError('MISSING_FINANCIAL_EVIDENCE', 'Une empreinte SHA-256 valide de la preuve est obligatoire.');
  const submittedAt = new Date(now).toISOString();

  return database.transaction(() => {
    requireActiveAdmin(database, submittedByUserId);
    const provider = database.prepare(`
      SELECT id, state, approved_by_user_id, approved_at, rewarded_traffic_authorized_at, cash_rewards_authorized_at
      FROM advertising_providers WHERE id = ?
    `).get(providerId);
    if (!provider || !['approved', 'disabled', 'review'].includes(provider.state)
      || !provider.approved_by_user_id || !provider.approved_at
      || !provider.rewarded_traffic_authorized_at || !provider.cash_rewards_authorized_at) {
      throw serviceError('PROVIDER_NOT_APPROVED', 'Un encaissement du pool exige un fournisseur auparavant approuvé et autorisé.');
    }
    const existing = database.prepare(`
      SELECT id, amount_cents AS amountCents, external_reference AS externalReference,
        submitted_by_user_id AS submittedByUserId
      FROM contest_funding_pool_reconciliations
      WHERE provider_id = ? AND idempotency_key = ?
    `).get(providerId, key);
    if (existing) {
      if (existing.amountCents === amountCents && existing.externalReference === sourceReference
        && existing.submittedByUserId === submittedByUserId) {
        const evidence = database.prepare(`
          SELECT id, evidence_reference AS evidenceReference, evidence_sha256 AS evidenceSha256,
            idempotency_key AS idempotencyKey, revision_reason AS revisionReason,
            submitted_by_user_id AS submittedByUserId
          FROM contest_funding_pool_evidence WHERE reconciliation_id = ? AND revision = 1
        `).get(existing.id);
        if (evidence?.evidenceReference === proofReference && evidence?.evidenceSha256 === digest
          && evidence?.idempotencyKey === key && evidence?.revisionReason === proofReason
          && evidence?.submittedByUserId === submittedByUserId) {
          const review = database.prepare(`
            SELECT decision FROM contest_funding_pool_reviews
            WHERE evidence_id = (SELECT id FROM contest_funding_pool_evidence WHERE reconciliation_id = ? ORDER BY revision DESC LIMIT 1)
          `).get(existing.id);
          return { id: existing.id, created: false, state: review?.decision ?? 'pending_review' };
        }
      }
      throw serviceError('IDEMPOTENCY_CONFLICT', 'Cette clé désigne déjà une autre opération du pool financier.');
    }
    const reusedReference = database.prepare(`
      SELECT id FROM contest_funding_pool_reconciliations
      WHERE provider_id = ? AND external_reference = ?
      UNION ALL
      SELECT id FROM contest_financial_reconciliations
      WHERE provider_id = ? AND external_reference = ?
      LIMIT 1
    `).get(providerId, sourceReference, providerId, sourceReference);
    if (reusedReference) throw serviceError('RECONCILIATION_DUPLICATE_REFERENCE', 'Cette référence d’encaissement est déjà enregistrée dans le registre financier.');

    const id = randomUUID();
    const evidenceId = randomUUID();
    database.prepare(`
      INSERT INTO contest_funding_pool_reconciliations (
        id, provider_id, amount_cents, currency_code, external_reference,
        idempotency_key, submitted_by_user_id, submitted_at
      ) VALUES (?, ?, ?, 'EUR', ?, ?, ?, ?)
    `).run(id, providerId, amountCents, sourceReference, key, submittedByUserId, submittedAt);
    database.prepare(`
      INSERT INTO contest_funding_pool_evidence (
        id, reconciliation_id, revision, evidence_reference, evidence_sha256,
        idempotency_key, revision_reason, submitted_by_user_id, submitted_at
      ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)
    `).run(evidenceId, id, proofReference, digest, key, proofReason, submittedByUserId, submittedAt);
    appendAudit(database, {
      actorUserId: submittedByUserId, action: 'finance.funding_pool_reconciliation_submitted',
      targetKind: 'funding_pool_reconciliation', targetId: id,
      reason: `Encaissement global déclaré en attente d’examen indépendant. ${proofReason}`,
      requestId,
    });
    return { id, evidenceId, created: true, state: 'pending_review' };
  }).immediate();
}

export function addFundingPoolEvidenceRevision(database, {
  reconciliationId, evidenceReference, evidenceSha256, idempotencyKey,
  submittedByUserId, reason, requestId, now = Date.now(),
}) {
  reconciliationId = requiredIdentifier(reconciliationId, 'L’identifiant de rapprochement');
  submittedByUserId = requiredIdentifier(submittedByUserId, 'L’identifiant de l’administrateur');
  const proofReference = requiredText(evidenceReference, 1, 500, 'MISSING_FINANCIAL_EVIDENCE', 'La référence de preuve');
  const digest = typeof evidenceSha256 === 'string' ? evidenceSha256.trim().toLowerCase() : '';
  if (!SHA256.test(digest)) throw serviceError('MISSING_FINANCIAL_EVIDENCE', 'Une empreinte SHA-256 valide de la preuve est obligatoire.');
  const key = requiredText(idempotencyKey, 1, 200, 'INVALID_IDEMPOTENCY_KEY', 'La clé d’idempotence');
  const note = requiredText(reason, 8, 240, 'INVALID_REASON', 'Le motif');
  return database.transaction(() => {
    requireActiveAdmin(database, submittedByUserId);
    const reconciliation = database.prepare('SELECT id, submitted_by_user_id AS submittedByUserId FROM contest_funding_pool_reconciliations WHERE id = ?').get(reconciliationId);
    if (!reconciliation) throw serviceError('RECONCILIATION_NOT_FOUND', 'Rapprochement du pool introuvable.');
    const approved = database.prepare(`
      SELECT 1 FROM contest_funding_pool_reviews
      WHERE reconciliation_id = ? AND decision = 'approved' LIMIT 1
    `).get(reconciliationId);
    if (approved) throw serviceError('RECONCILIATION_ALREADY_APPROVED', 'Un encaissement du pool approuvé ne peut pas être remplacé.');
    const existing = database.prepare(`
      SELECT id, revision, evidence_reference AS evidenceReference,
        evidence_sha256 AS evidenceSha256, revision_reason AS revisionReason,
        submitted_by_user_id AS submittedByUserId
      FROM contest_funding_pool_evidence WHERE reconciliation_id = ? AND idempotency_key = ?
    `).get(reconciliationId, key);
    if (existing) {
      if (existing.evidenceReference === proofReference && existing.evidenceSha256 === digest
        && existing.revisionReason === note && existing.submittedByUserId === submittedByUserId) {
        return { id: existing.id, reconciliationId, revision: existing.revision, created: false };
      }
      throw serviceError('IDEMPOTENCY_CONFLICT', 'Cette clé désigne déjà une autre révision de preuve.');
    }
    const revision = database.prepare('SELECT COALESCE(MAX(revision), 0) AS revision FROM contest_funding_pool_evidence WHERE reconciliation_id = ?').get(reconciliationId).revision + 1;
    const evidenceId = randomUUID();
    const submittedAt = new Date(now).toISOString();
    database.prepare(`
      INSERT INTO contest_funding_pool_evidence (
        id, reconciliation_id, revision, evidence_reference, evidence_sha256,
        idempotency_key, revision_reason, submitted_by_user_id, submitted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(evidenceId, reconciliationId, revision, proofReference, digest, key, note, submittedByUserId, submittedAt);
    appendAudit(database, {
      actorUserId: submittedByUserId, action: 'finance.funding_pool_evidence_updated',
      targetKind: 'funding_pool_reconciliation', targetId: reconciliationId,
      reason: note, requestId,
    });
    return { id: evidenceId, reconciliationId, revision, created: true, submittedAt };
  }).immediate();
}

export function reviewFundingPoolReconciliation(database, {
  reconciliationId, evidenceId, decision, reason, reviewerUserId, requestId, now = Date.now(),
}) {
  reconciliationId = requiredIdentifier(reconciliationId, 'L’identifiant de rapprochement');
  evidenceId = requiredIdentifier(evidenceId, 'L’identifiant de version de preuve');
  reviewerUserId = requiredIdentifier(reviewerUserId, 'L’identifiant du réviseur');
  if (!['approved', 'rejected'].includes(decision)) throw serviceError('INVALID_RECONCILIATION_DECISION', 'La décision doit être approved ou rejected.');
  const reviewReason = requiredText(reason, 8, 240, 'INVALID_REASON', 'Le motif de revue');
  return database.transaction(() => {
    requireActiveAdmin(database, reviewerUserId);
    const reconciliation = database.prepare(`
      SELECT id, submitted_by_user_id AS submittedByUserId
      FROM contest_funding_pool_reconciliations WHERE id = ?
    `).get(reconciliationId);
    if (!reconciliation) throw serviceError('RECONCILIATION_NOT_FOUND', 'Rapprochement du pool introuvable.');
    const evidence = database.prepare(`
      SELECT id, submitted_by_user_id AS submittedByUserId
      FROM contest_funding_pool_evidence WHERE id = ? AND reconciliation_id = ?
    `).get(evidenceId, reconciliationId);
    if (!evidence) throw serviceError('EVIDENCE_NOT_FOUND', 'La version de preuve ne correspond pas à cet encaissement du pool.');
    const existingReview = database.prepare(`
      SELECT id, reviewer_user_id AS reviewerUserId, decision, reason, reviewed_at AS reviewedAt
      FROM contest_funding_pool_reviews WHERE evidence_id = ?
    `).get(evidence.id);
    if (existingReview) {
      if (existingReview.reviewerUserId === reviewerUserId && existingReview.decision === decision
        && existingReview.reason === reviewReason) {
        return {
          id: existingReview.id, reconciliationId, evidenceId: evidence.id, decision,
          reviewedAt: existingReview.reviewedAt, created: false,
          availableCents: decision === 'approved' ? getVerifiedFundingPoolSummary(database).availableCents : null,
        };
      }
      throw serviceError('RECONCILIATION_ALREADY_REVIEWED', 'Cette version de preuve a déjà reçu une décision.');
    }
    const currentEvidence = database.prepare(`
      SELECT id FROM contest_funding_pool_evidence WHERE reconciliation_id = ? ORDER BY revision DESC LIMIT 1
    `).get(reconciliationId);
    if (!currentEvidence || currentEvidence.id !== evidence.id) {
      throw serviceError('EVIDENCE_REVISION_CHANGED', 'La preuve a changé depuis son affichage; recharge les données avant la revue.');
    }
    if (reviewerUserId === reconciliation.submittedByUserId || reviewerUserId === evidence.submittedByUserId) {
      throw serviceError('INDEPENDENT_REVIEW_REQUIRED', 'Le déposant de l’encaissement ou de la preuve ne peut pas l’approuver.');
    }
    if (database.prepare(`SELECT 1 FROM contest_funding_pool_reviews WHERE reconciliation_id = ? AND decision = 'approved'`).get(reconciliationId)) {
      throw serviceError('RECONCILIATION_ALREADY_APPROVED', 'Cet encaissement du pool est déjà approuvé.');
    }
    const id = randomUUID();
    const reviewedAt = new Date(now).toISOString();
    database.prepare(`
      INSERT INTO contest_funding_pool_reviews (
        id, reconciliation_id, evidence_id, reviewer_user_id, decision, reason, reviewed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, reconciliationId, evidence.id, reviewerUserId, decision, reviewReason, reviewedAt);
    appendAudit(database, {
      actorUserId: reviewerUserId, action: `finance.funding_pool_${decision}`,
      targetKind: 'funding_pool_reconciliation', targetId: reconciliationId,
      reason: reviewReason, requestId,
    });
    return {
      id, reconciliationId, evidenceId: evidence.id, decision, reviewedAt, created: true,
      availableCents: decision === 'approved' ? getVerifiedFundingPoolSummary(database).availableCents : null,
    };
  }).immediate();
}

function approvedReceiptSource(database, sourceKind, reconciliationId) {
  if (sourceKind === 'cycle') {
    return database.prepare(`
      SELECT receipt.id, receipt.amount_cents AS amountCents,
        receipt.external_reference AS externalReference,
        receipt.submitted_by_user_id AS submittedByUserId,
        receipt.contest_id AS contestId, contests.cycle_number AS cycleNumber,
        receipt.provider_id AS providerId, providers.display_name AS provider
      FROM contest_financial_reconciliations AS receipt
      JOIN leaderboard_contests AS contests ON contests.id = receipt.contest_id
      JOIN advertising_providers AS providers ON providers.id = receipt.provider_id
      JOIN contest_financial_evidence AS evidence
        ON evidence.reconciliation_id = receipt.id
       AND evidence.revision = (SELECT MAX(latest.revision) FROM contest_financial_evidence AS latest WHERE latest.reconciliation_id = receipt.id)
      JOIN contest_financial_reconciliation_reviews AS reviews
        ON reviews.evidence_id = evidence.id AND reviews.decision = 'approved'
      WHERE receipt.id = ? AND receipt.currency_code = 'EUR'
    `).get(reconciliationId);
  }
  if (sourceKind === 'funding_pool') {
    return database.prepare(`
      SELECT receipt.id, receipt.amount_cents AS amountCents,
        receipt.external_reference AS externalReference,
        receipt.submitted_by_user_id AS submittedByUserId,
        NULL AS contestId, NULL AS cycleNumber,
        receipt.provider_id AS providerId, providers.display_name AS provider
      FROM contest_funding_pool_reconciliations AS receipt
      JOIN advertising_providers AS providers ON providers.id = receipt.provider_id
      JOIN contest_funding_pool_evidence AS evidence
        ON evidence.reconciliation_id = receipt.id
       AND evidence.revision = (SELECT MAX(latest.revision) FROM contest_funding_pool_evidence AS latest WHERE latest.reconciliation_id = receipt.id)
      JOIN contest_funding_pool_reviews AS reviews
        ON reviews.evidence_id = evidence.id AND reviews.decision = 'approved'
      WHERE receipt.id = ? AND receipt.currency_code = 'EUR'
    `).get(reconciliationId);
  }
  return null;
}

function activeReceiptReversalAmount(database, sourceKind, reconciliationId) {
  const sourceColumn = sourceKind === 'cycle' ? 'cycle_reconciliation_id' : 'funding_pool_reconciliation_id';
  return database.prepare(`
    SELECT COALESCE(SUM(reversals.amount_cents), 0) AS amountCents
    FROM financial_receipt_reversals AS reversals
    LEFT JOIN financial_receipt_reversal_reviews AS reviews ON reviews.reversal_id = reversals.id
    WHERE reversals.source_kind = ? AND reversals.${sourceColumn} = ?
      AND (reviews.decision IS NULL OR reviews.decision = 'approved')
  `).get(sourceKind, reconciliationId).amountCents;
}

export function createFinancialReceiptReversal(database, {
  sourceKind, reconciliationId, reversalType, amountCents, externalReference,
  idempotencyKey, reason, submittedByUserId, requestId, now = Date.now(),
}) {
  if (!['cycle', 'funding_pool'].includes(sourceKind)) {
    throw serviceError('INVALID_REVERSAL_SOURCE', 'La source doit être un rapprochement de cycle ou du pool global.');
  }
  reconciliationId = requiredIdentifier(reconciliationId, 'L’identifiant du rapprochement source');
  submittedByUserId = requiredIdentifier(submittedByUserId, 'L’identifiant de l’administrateur');
  if (!['refund', 'chargeback', 'provider_reversal', 'cancelled', 'invalidated'].includes(reversalType)) {
    throw serviceError('INVALID_REVERSAL_TYPE', 'Le type de contrepassation est invalide.');
  }
  if (!amountIsSafe(amountCents)) throw serviceError('INVALID_REVERSAL_AMOUNT', 'Le montant de contrepassation doit être positif en centimes EUR entiers.');
  const reference = requiredText(externalReference, 1, 200, 'INVALID_REVERSAL_REFERENCE', 'La référence externe de contrepassation');
  const key = requiredText(idempotencyKey, 1, 200, 'INVALID_IDEMPOTENCY_KEY', 'La clé d’idempotence');
  const note = requiredText(reason, 8, 500, 'INVALID_REASON', 'La justification de contrepassation');
  const submittedAt = new Date(now).toISOString();

  return database.transaction(() => {
    requireActiveAdmin(database, submittedByUserId);
    const source = approvedReceiptSource(database, sourceKind, reconciliationId);
    if (!source) throw serviceError('RECEIPT_NOT_APPROVED', 'Une contrepassation exige un encaissement EUR précédemment approuvé et sa preuve courante.');
    if (reference === source.externalReference) {
      throw serviceError('INVALID_REVERSAL_REFERENCE', 'La référence de contrepassation doit être différente de celle de l’encaissement source.');
    }
    const sourceIdColumn = sourceKind === 'cycle' ? 'cycle_reconciliation_id' : 'funding_pool_reconciliation_id';
    const existingByKey = database.prepare(`
      SELECT id, reversal_type AS reversalType, amount_cents AS amountCents,
        external_reference AS externalReference, reason, submitted_by_user_id AS submittedByUserId
      FROM financial_receipt_reversals
      WHERE source_kind = ? AND ${sourceIdColumn} = ? AND idempotency_key = ?
    `).get(sourceKind, reconciliationId, key);
    if (existingByKey) {
      if (existingByKey.reversalType === reversalType && existingByKey.amountCents === amountCents
        && existingByKey.externalReference === reference && existingByKey.reason === note
        && existingByKey.submittedByUserId === submittedByUserId) {
        const review = database.prepare(`
          SELECT decision FROM financial_receipt_reversal_reviews WHERE reversal_id = ?
        `).get(existingByKey.id);
        return { id: existingByKey.id, created: false, state: review?.decision ?? 'pending_review' };
      }
      throw serviceError('IDEMPOTENCY_CONFLICT', 'Cette clé désigne déjà une autre contrepassation.');
    }
    const duplicateReference = database.prepare(`
      SELECT id FROM financial_receipt_reversals
      WHERE source_kind = ? AND ${sourceIdColumn} = ? AND external_reference = ?
    `).get(sourceKind, reconciliationId, reference);
    if (duplicateReference) {
      throw serviceError('REVERSAL_DUPLICATE_REFERENCE', 'Cette référence externe de remboursement ou reprise est déjà enregistrée.');
    }
    const remainingCents = source.amountCents - activeReceiptReversalAmount(database, sourceKind, reconciliationId);
    if (amountCents > remainingCents) {
      throw serviceError('REVERSAL_EXCEEDS_SOURCE', `La contrepassation dépasse le solde non contrepassé de ${remainingCents} centimes.`);
    }

    const id = randomUUID();
    database.prepare(`
      INSERT INTO financial_receipt_reversals (
        id, source_kind, cycle_reconciliation_id, funding_pool_reconciliation_id,
        reversal_type, amount_cents, external_reference, idempotency_key, reason,
        submitted_by_user_id, submitted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, sourceKind, sourceKind === 'cycle' ? reconciliationId : null,
      sourceKind === 'funding_pool' ? reconciliationId : null, reversalType,
      amountCents, reference, key, note, submittedByUserId, submittedAt);
    appendAudit(database, {
      actorUserId: submittedByUserId, action: 'finance.receipt_reversal_submitted',
      targetKind: 'financial_receipt_reversal', targetId: id,
      reason: `${reversalType} déclaré pour ${amountCents} centimes EUR sur ${source.externalReference}. ${note}`,
      requestId,
    });
    return {
      id, created: true, state: 'pending_review', sourceKind,
      reconciliationId, amountCents, reversalType, remainingCents: remainingCents - amountCents,
      availableCents: sourceKind === 'funding_pool'
        ? getVerifiedFundingPoolSummary(database).availableCents
        : getVerifiedFundingSummary(database, source.contestId).availableCents,
      manualInterventionRequired: false,
    };
  }).immediate();
}

export function reviewFinancialReceiptReversal(database, {
  reversalId, decision, reason, reviewerUserId, requestId, now = Date.now(),
}) {
  reversalId = requiredIdentifier(reversalId, 'L’identifiant de contrepassation');
  reviewerUserId = requiredIdentifier(reviewerUserId, 'L’identifiant du réviseur');
  if (!['approved', 'rejected'].includes(decision)) {
    throw serviceError('INVALID_RECONCILIATION_DECISION', 'La décision doit être approved ou rejected.');
  }
  const reviewReason = requiredText(reason, 8, 240, 'INVALID_REASON', 'Le motif de revue');
  return database.transaction(() => {
    requireActiveAdmin(database, reviewerUserId);
    const reversal = database.prepare(`
      SELECT reversals.id, reversals.source_kind AS sourceKind,
        reversals.cycle_reconciliation_id AS cycleReconciliationId,
        reversals.funding_pool_reconciliation_id AS fundingPoolReconciliationId,
        reversals.reversal_type AS reversalType, reversals.amount_cents AS amountCents,
        reversals.external_reference AS externalReference, reversals.reason,
        reversals.submitted_by_user_id AS submittedByUserId,
        COALESCE(cycle_receipt.submitted_by_user_id, pool_receipt.submitted_by_user_id) AS sourceSubmittedByUserId,
        cycle_receipt.contest_id AS contestId
      FROM financial_receipt_reversals AS reversals
      LEFT JOIN contest_financial_reconciliations AS cycle_receipt
        ON cycle_receipt.id = reversals.cycle_reconciliation_id
      LEFT JOIN contest_funding_pool_reconciliations AS pool_receipt
        ON pool_receipt.id = reversals.funding_pool_reconciliation_id
      WHERE reversals.id = ?
    `).get(reversalId);
    if (!reversal) throw serviceError('REVERSAL_NOT_FOUND', 'Contrepassation introuvable.');
    const existingReview = database.prepare(`
      SELECT id, reviewer_user_id AS reviewerUserId, decision, reason, reviewed_at AS reviewedAt
      FROM financial_receipt_reversal_reviews WHERE reversal_id = ?
    `).get(reversalId);
    if (existingReview) {
      if (existingReview.reviewerUserId === reviewerUserId && existingReview.decision === decision
        && existingReview.reason === reviewReason) {
        return {
          id: existingReview.id, reversalId, decision, created: false,
          reviewedAt: existingReview.reviewedAt, manualInterventionRequired: false,
        };
      }
      throw serviceError('REVERSAL_ALREADY_REVIEWED', 'Cette contrepassation a déjà reçu une décision indépendante.');
    }
    if (reviewerUserId === reversal.submittedByUserId || reviewerUserId === reversal.sourceSubmittedByUserId) {
      throw serviceError('INDEPENDENT_REVIEW_REQUIRED', 'Le déposant de la contrepassation ou de l’encaissement source ne peut pas la valider.');
    }

    const id = randomUUID();
    const reviewedAt = new Date(now).toISOString();
    database.prepare(`
      INSERT INTO financial_receipt_reversal_reviews (
        id, reversal_id, reviewer_user_id, decision, reason, reviewed_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, reversalId, reviewerUserId, decision, reviewReason, reviewedAt);
    appendAudit(database, {
      actorUserId: reviewerUserId, action: `finance.receipt_reversal_${decision}`,
      targetKind: 'financial_receipt_reversal', targetId: reversalId,
      reason: reviewReason, requestId,
    });

    const affectedContestIds = reversal.sourceKind === 'cycle'
      ? [reversal.contestId]
      : database.prepare(`
        SELECT DISTINCT contest_id AS contestId FROM contest_cycle_funding_reservations
        WHERE reconciliation_id = ? ORDER BY contest_id
      `).all(reversal.fundingPoolReconciliationId).map((row) => row.contestId);
    const affectedCycles = affectedContestIds.map((contestId) => ({
      contestId,
      ...getVerifiedFundingSummary(database, contestId),
    }));
    const fundingPool = getVerifiedFundingPoolSummary(database);
    const manualInterventionRequired = decision === 'approved' && affectedCycles.some((cycle) =>
      cycle.reservationShortfallCents > 0 || cycle.allocatedShortfallCents > 0 || cycle.availableCents < 0);
    return {
      id, reversalId, decision, reviewedAt, created: true,
      affectedCycles, fundingPool,
      manualInterventionRequired,
      warning: manualInterventionRequired
        ? 'La contrepassation a réduit des fonds déjà réservés/alloués. Aucune récompense existante n’a été retirée automatiquement; intervention humaine requise.'
        : null,
    };
  }).immediate();
}

function financialReceiptReversalRows(database) {
  return database.prepare(`
    SELECT reversals.id, reversals.source_kind AS sourceKind,
      COALESCE(reversals.cycle_reconciliation_id, reversals.funding_pool_reconciliation_id) AS reconciliationId,
      cycle_receipt.contest_id AS contestId, contests.cycle_number AS cycleNumber,
      COALESCE(cycle_receipt.external_reference, pool_receipt.external_reference) AS sourceReference,
      COALESCE(cycle_receipt.amount_cents, pool_receipt.amount_cents) AS sourceAmountCents,
      COALESCE(cycle_receipt.provider_id, pool_receipt.provider_id) AS providerId,
      providers.display_name AS provider,
      reversals.reversal_type AS reversalType, reversals.amount_cents AS amountCents,
      reversals.external_reference AS externalReference, reversals.idempotency_key AS idempotencyKey,
      reversals.reason, reversals.submitted_by_user_id AS submittedByUserId,
      COALESCE(cycle_receipt.submitted_by_user_id, pool_receipt.submitted_by_user_id) AS sourceSubmittedByUserId,
      COALESCE(NULLIF(submitters.pseudonym, ''), submitters.email) AS submittedBy,
      reversals.submitted_at AS submittedAt, reviews.decision, reviews.reason AS reviewReason,
      reviews.reviewer_user_id AS reviewerUserId,
      COALESCE(NULLIF(reviewers.pseudonym, ''), reviewers.email) AS reviewer,
      reviews.reviewed_at AS reviewedAt
    FROM financial_receipt_reversals AS reversals
    LEFT JOIN contest_financial_reconciliations AS cycle_receipt
      ON cycle_receipt.id = reversals.cycle_reconciliation_id
    LEFT JOIN contest_funding_pool_reconciliations AS pool_receipt
      ON pool_receipt.id = reversals.funding_pool_reconciliation_id
    LEFT JOIN leaderboard_contests AS contests ON contests.id = cycle_receipt.contest_id
    JOIN advertising_providers AS providers
      ON providers.id = COALESCE(cycle_receipt.provider_id, pool_receipt.provider_id)
    JOIN users AS submitters ON submitters.id = reversals.submitted_by_user_id
    LEFT JOIN financial_receipt_reversal_reviews AS reviews ON reviews.reversal_id = reversals.id
    LEFT JOIN users AS reviewers ON reviewers.id = reviews.reviewer_user_id
    ORDER BY reversals.submitted_at DESC, reversals.id DESC LIMIT 500
  `).all();
}

export function recordProviderRevenueEntry(database, {
  attemptId, providerId, stage, amountMinorUnits, currencyCode,
  externalReference, idempotencyKey, requestId = 'internal-provider-revenue', now = Date.now(),
}) {
  attemptId = requiredIdentifier(attemptId, 'L’identifiant de tentative');
  providerId = requiredIdentifier(providerId, 'L’identifiant fournisseur');
  if (!['estimated', 'confirmed'].includes(stage)) {
    throw serviceError('INVALID_REVENUE_STAGE', 'Les revenus encaissés sont alimentés uniquement par un rapprochement financier approuvé.');
  }
  if (!amountIsSafe(amountMinorUnits)) throw serviceError('INVALID_REVENUE_AMOUNT', 'Le montant doit être un entier positif en unité mineure.');
  if (typeof currencyCode !== 'string' || !CURRENCY.test(currencyCode)) throw serviceError('INVALID_CURRENCY', 'Code devise invalide.');
  const sourceReference = requiredText(externalReference, 1, 200, 'INVALID_REVENUE_REFERENCE', 'La référence fournisseur');
  const key = requiredText(idempotencyKey, 1, 200, 'INVALID_IDEMPOTENCY_KEY', 'La clé d’idempotence');
  const recordedAt = new Date(now).toISOString();

  return database.transaction(() => {
    const attempt = database.prepare(`
      SELECT attempts.id, attempts.provider_id AS providerId, attempts.contest_id AS contestId,
        attempts.state, attempts.counted_event_id AS countedEventId,
        providers.state AS providerState, providers.rewarded_traffic_authorized_at AS rewardedAuthorizedAt,
        providers.cash_rewards_authorized_at AS cashAuthorizedAt
      FROM video_ad_attempts AS attempts
      JOIN advertising_providers AS providers ON providers.id = attempts.provider_id
      WHERE attempts.id = ? AND attempts.provider_id = ?
    `).get(attemptId, providerId);
    if (!attempt || !attempt.contestId || !['completed', 'validated'].includes(attempt.state)) {
      throw serviceError('REVENUE_ATTEMPT_NOT_ELIGIBLE', 'Le revenu doit référencer une tentative terminée du cycle et du fournisseur indiqués.');
    }
    if (attempt.providerState !== 'approved' || !attempt.rewardedAuthorizedAt || !attempt.cashAuthorizedAt) {
      throw serviceError('PROVIDER_NOT_APPROVED', 'Le fournisseur n’est pas actuellement approuvé pour le trafic récompensé et les récompenses monétaires.');
    }
    if (stage === 'confirmed' && attempt.state !== 'validated') {
      throw serviceError('REVENUE_ATTEMPT_NOT_ELIGIBLE', 'Un revenu confirmé exige une conversion fournisseur validée.');
    }
    if (attempt.state === 'validated') {
      const activeCountedEvent = database.prepare(`
        SELECT 1 FROM contest_ad_events AS events
        WHERE events.id = ? AND events.provider_id = ? AND events.state = 'accepted'
          AND NOT EXISTS (SELECT 1 FROM contest_counter_adjustments WHERE source_event_id = events.id)
          AND NOT EXISTS (SELECT 1 FROM contest_ad_event_reversals WHERE source_event_id = events.id)
      `).get(attempt.countedEventId, providerId);
      if (!activeCountedEvent) throw serviceError('REVENUE_ATTEMPT_NOT_ELIGIBLE', 'L’événement vidéo a été corrigé ou annulé.');
    }

    const existingByKey = database.prepare(`
      SELECT id, attempt_id AS attemptId, amount_minor_units AS amountMinorUnits,
        currency_code AS currencyCode, external_reference AS externalReference
      FROM video_ad_revenue_entries
      WHERE provider_id = ? AND stage = ? AND idempotency_key = ?
    `).get(providerId, stage, key);
    if (existingByKey) {
      if (existingByKey.attemptId === attemptId && existingByKey.amountMinorUnits === amountMinorUnits
        && existingByKey.currencyCode === currencyCode && existingByKey.externalReference === sourceReference) {
        return { id: existingByKey.id, created: false, stage, contestId: attempt.contestId };
      }
      throw serviceError('IDEMPOTENCY_CONFLICT', 'Cette clé a déjà été utilisée pour une opération financière différente.');
    }
    const existingByReference = database.prepare(`
      SELECT id, attempt_id AS attemptId, amount_minor_units AS amountMinorUnits,
        currency_code AS currencyCode, idempotency_key AS idempotencyKey
      FROM video_ad_revenue_entries
      WHERE provider_id = ? AND stage = ? AND external_reference = ? AND entry_type = 'original'
    `).get(providerId, stage, sourceReference);
    if (existingByReference) {
      if (existingByReference.attemptId === attemptId && existingByReference.amountMinorUnits === amountMinorUnits
        && existingByReference.currencyCode === currencyCode) {
        return { id: existingByReference.id, created: false, stage, contestId: attempt.contestId };
      }
      throw serviceError('REVENUE_SOURCE_CONFLICT', 'Cette référence fournisseur existe déjà pour une écriture différente.');
    }

    const id = randomUUID();
    database.prepare(`
      INSERT INTO video_ad_revenue_entries (
        id, attempt_id, provider_id, stage, entry_type, amount_minor_units,
        currency_code, source_entry_id, reason, recorded_by_user_id, recorded_at,
        effective_at, idempotency_key, external_reference
      ) VALUES (?, ?, ?, ?, 'original', ?, ?, NULL, NULL, NULL, ?, NULL, ?, ?)
    `).run(id, attemptId, providerId, stage, amountMinorUnits, currencyCode, recordedAt, key, sourceReference);
    appendAudit(database, {
      action: 'finance.provider_revenue_recorded',
      targetKind: 'video_ad_revenue_entry', targetId: id,
      reason: `Écriture ${stage} enregistrée par la frontière adaptateur interne; référence ${sourceReference}.`,
      requestId,
    });
    return { id, created: true, stage, contestId: attempt.contestId };
  }).immediate();
}

export function recordProviderRevenueAdjustment(database, {
  sourceEntryId, providerId, entryType, amountMinorUnits, externalReference,
  idempotencyKey, reason, requestId = 'internal-provider-revenue-adjustment', now = Date.now(),
}) {
  sourceEntryId = requiredIdentifier(sourceEntryId, 'L’identifiant de l’écriture source');
  providerId = requiredIdentifier(providerId, 'L’identifiant fournisseur');
  if (!['correction', 'cancellation'].includes(entryType)) {
    throw serviceError('INVALID_REVENUE_ENTRY_TYPE', 'La compensation doit être une correction ou une annulation.');
  }
  if (!Number.isSafeInteger(amountMinorUnits) || amountMinorUnits === 0
    || (entryType === 'cancellation' && amountMinorUnits >= 0)) {
    throw serviceError('INVALID_REVENUE_AMOUNT', 'Une correction exige un delta entier non nul; une annulation doit être négative.');
  }
  const sourceReference = requiredText(externalReference, 1, 200, 'INVALID_REVENUE_REFERENCE', 'La référence de compensation');
  const key = requiredText(idempotencyKey, 1, 200, 'INVALID_IDEMPOTENCY_KEY', 'La clé d’idempotence');
  const note = requiredText(reason, 8, 240, 'INVALID_REASON', 'Le motif de compensation');
  const recordedAt = new Date(now).toISOString();

  return database.transaction(() => {
    const source = database.prepare(`
      SELECT entries.id, entries.attempt_id AS attemptId, entries.provider_id AS providerId, entries.stage,
        entries.amount_minor_units AS amountMinorUnits, entries.currency_code AS currencyCode,
        attempts.contest_id AS contestId
      FROM video_ad_revenue_entries AS entries
      JOIN video_ad_attempts AS attempts ON attempts.id = entries.attempt_id
      WHERE entries.id = ? AND entries.provider_id = ? AND entries.entry_type = 'original'
    `).get(sourceEntryId, providerId);
    if (!source || !['estimated', 'confirmed'].includes(source.stage)) {
      throw serviceError('REVENUE_SOURCE_NOT_FOUND', 'L’écriture source originale est introuvable ou ne peut pas être compensée.');
    }
    const existing = database.prepare(`
      SELECT id, source_entry_id AS sourceEntryId, entry_type AS entryType,
        amount_minor_units AS amountMinorUnits, external_reference AS externalReference, reason
      FROM video_ad_revenue_entries
      WHERE provider_id = ? AND stage = ? AND idempotency_key = ?
    `).get(providerId, source.stage, key);
    if (existing) {
      if (existing.sourceEntryId === sourceEntryId && existing.entryType === entryType
        && existing.amountMinorUnits === amountMinorUnits && existing.externalReference === sourceReference
        && existing.reason === note) {
        return { id: existing.id, created: false, entryType, stage: source.stage, contestId: source.contestId };
      }
      throw serviceError('IDEMPOTENCY_CONFLICT', 'Cette clé a déjà été utilisée pour une compensation différente.');
    }
    const existingReference = database.prepare(`
      SELECT id, source_entry_id AS sourceEntryId, entry_type AS entryType,
        amount_minor_units AS amountMinorUnits, reason
      FROM video_ad_revenue_entries
      WHERE provider_id = ? AND stage = ? AND external_reference = ?
        AND entry_type IN ('correction', 'cancellation')
    `).get(providerId, source.stage, sourceReference);
    if (existingReference) {
      if (existingReference.sourceEntryId === sourceEntryId && existingReference.entryType === entryType
        && existingReference.amountMinorUnits === amountMinorUnits && existingReference.reason === note) {
        return { id: existingReference.id, created: false, entryType, stage: source.stage, contestId: source.contestId };
      }
      throw serviceError('REVENUE_SOURCE_CONFLICT', 'Cette référence de compensation existe déjà pour une autre opération.');
    }
    const sourceTotal = database.prepare(`
      SELECT COALESCE(SUM(amount_minor_units), 0) AS totalMinorUnits
      FROM video_ad_revenue_entries
      WHERE id = ? OR source_entry_id = ?
    `).get(sourceEntryId, sourceEntryId).totalMinorUnits;
    if (sourceTotal + amountMinorUnits < 0) {
      throw serviceError('REVENUE_ADJUSTMENT_EXCEEDS_SOURCE', 'La compensation ne peut pas rendre le revenu net de la source négatif.');
    }
    const id = randomUUID();
    database.prepare(`
      INSERT INTO video_ad_revenue_entries (
        id, attempt_id, provider_id, stage, entry_type, amount_minor_units,
        currency_code, source_entry_id, reason, recorded_by_user_id, recorded_at,
        effective_at, idempotency_key, external_reference
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)
    `).run(id, source.attemptId, providerId, source.stage, entryType, amountMinorUnits,
      source.currencyCode, sourceEntryId, note, recordedAt, recordedAt, key, sourceReference);
    appendAudit(database, {
      action: `finance.provider_revenue_${entryType}`,
      targetKind: 'video_ad_revenue_entry', targetId: id,
      reason: note, requestId,
    });
    return { id, created: true, entryType, stage: source.stage, contestId: source.contestId };
  }).immediate();
}

export function createFinancialReconciliation(database, {
  contestId, providerId, amountCents, externalReference, idempotencyKey,
  evidenceReference, evidenceSha256, evidenceReason, submittedByUserId, requestId, now = Date.now(),
}) {
  contestId = requiredIdentifier(contestId, 'L’identifiant du cycle');
  providerId = requiredIdentifier(providerId, 'L’identifiant fournisseur');
  submittedByUserId = requiredIdentifier(submittedByUserId, 'L’identifiant du déposant');
  if (!amountIsSafe(amountCents)) throw serviceError('INVALID_RECONCILIATION_AMOUNT', 'Le rapprochement doit être un montant EUR positif en centimes entiers.');
  const sourceReference = requiredText(externalReference, 1, 200, 'INVALID_RECONCILIATION_REFERENCE', 'La référence de transaction');
  const key = requiredText(idempotencyKey, 1, 200, 'INVALID_IDEMPOTENCY_KEY', 'La clé d’idempotence');
  const proofReference = requiredText(evidenceReference, 1, 500, 'MISSING_FINANCIAL_EVIDENCE', 'La référence de preuve');
  const proofReason = requiredText(evidenceReason, 8, 240, 'MISSING_FINANCIAL_EVIDENCE', 'La note de preuve');
  const digest = typeof evidenceSha256 === 'string' ? evidenceSha256.trim().toLowerCase() : '';
  if (!SHA256.test(digest)) throw serviceError('MISSING_FINANCIAL_EVIDENCE', 'Une empreinte SHA-256 valide de la preuve est obligatoire.');
  const submittedAt = new Date(now).toISOString();

  return database.transaction(() => {
    requireActiveAdmin(database, submittedByUserId);
    if (!database.prepare('SELECT 1 FROM leaderboard_contests WHERE id = ?').get(contestId)) {
      throw serviceError('CONTEST_NOT_FOUND', 'Le cycle de rapprochement est introuvable.');
    }
    const provider = database.prepare(`
      SELECT id, state, approved_by_user_id, approved_at, rewarded_traffic_authorized_at, cash_rewards_authorized_at
      FROM advertising_providers WHERE id = ?
    `).get(providerId);
    if (!provider || !['approved', 'disabled', 'review'].includes(provider.state)
      || !provider.approved_by_user_id || !provider.approved_at
      || !provider.rewarded_traffic_authorized_at || !provider.cash_rewards_authorized_at) {
      throw serviceError('PROVIDER_NOT_APPROVED', 'Un rapprochement exige un fournisseur auparavant approuvé et autorisé.');
    }
    const existing = database.prepare(`
      SELECT id, contest_id AS contestId, amount_cents AS amountCents,
        external_reference AS externalReference, idempotency_key AS idempotencyKey,
        submitted_by_user_id AS submittedByUserId
      FROM contest_financial_reconciliations
      WHERE provider_id = ? AND idempotency_key = ?
    `).get(providerId, key);
    if (existing) {
      if (existing.contestId === contestId && existing.amountCents === amountCents
        && existing.externalReference === sourceReference && existing.submittedByUserId === submittedByUserId) {
        const initialEvidence = database.prepare(`
          SELECT id, evidence_reference AS evidenceReference, evidence_sha256 AS evidenceSha256,
            idempotency_key AS idempotencyKey, revision_reason AS revisionReason,
            submitted_by_user_id AS submittedByUserId
          FROM contest_financial_evidence WHERE reconciliation_id = ? AND revision = 1
        `).get(existing.id);
        if (initialEvidence?.evidenceReference === proofReference && initialEvidence?.evidenceSha256 === digest
          && initialEvidence?.idempotencyKey === key && initialEvidence?.revisionReason === proofReason
          && initialEvidence?.submittedByUserId === submittedByUserId) {
          const review = database.prepare(`
            SELECT decision FROM contest_financial_reconciliation_reviews
            WHERE evidence_id = (SELECT id FROM contest_financial_evidence WHERE reconciliation_id = ? ORDER BY revision DESC LIMIT 1)
          `).get(existing.id);
          return { id: existing.id, created: false, state: review?.decision ?? 'pending_review' };
        }
      }
      throw serviceError('IDEMPOTENCY_CONFLICT', 'Cette clé de rapprochement désigne déjà une autre opération.');
    }
    const reusedReference = database.prepare(`
      SELECT id FROM contest_financial_reconciliations WHERE provider_id = ? AND external_reference = ?
    `).get(providerId, sourceReference);
    if (reusedReference) throw serviceError('RECONCILIATION_DUPLICATE_REFERENCE', 'Cette référence d’encaissement a déjà été rapprochée pour ce fournisseur.');

    const id = randomUUID();
    const evidenceId = randomUUID();
    database.prepare(`
      INSERT INTO contest_financial_reconciliations (
        id, contest_id, provider_id, amount_cents, currency_code,
        external_reference, idempotency_key, submitted_by_user_id, submitted_at
      ) VALUES (?, ?, ?, ?, 'EUR', ?, ?, ?, ?)
    `).run(id, contestId, providerId, amountCents, sourceReference, key, submittedByUserId, submittedAt);
    database.prepare(`
      INSERT INTO contest_financial_evidence (
        id, reconciliation_id, revision, evidence_reference, evidence_sha256,
        idempotency_key, revision_reason, submitted_by_user_id, submitted_at
      ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)
    `).run(evidenceId, id, proofReference, digest, key, proofReason, submittedByUserId, submittedAt);
    appendAudit(database, {
      actorUserId: submittedByUserId, action: 'finance.reconciliation_submitted',
      targetKind: 'financial_reconciliation', targetId: id,
      reason: `Rapprochement créé en attente de revue indépendante. ${proofReason}`,
      requestId,
    });
    return { id, evidenceId, created: true, state: 'pending_review' };
  }).immediate();
}

export function addFinancialEvidenceRevision(database, {
  reconciliationId, evidenceReference, evidenceSha256, idempotencyKey,
  submittedByUserId, reason, requestId, now = Date.now(),
}) {
  reconciliationId = requiredIdentifier(reconciliationId, 'L’identifiant de rapprochement');
  submittedByUserId = requiredIdentifier(submittedByUserId, 'L’identifiant de l’administrateur');
  const proofReference = requiredText(evidenceReference, 1, 500, 'MISSING_FINANCIAL_EVIDENCE', 'La référence de preuve');
  const digest = typeof evidenceSha256 === 'string' ? evidenceSha256.trim().toLowerCase() : '';
  if (!SHA256.test(digest)) throw serviceError('MISSING_FINANCIAL_EVIDENCE', 'Une empreinte SHA-256 valide de la preuve est obligatoire.');
  const key = requiredText(idempotencyKey, 1, 200, 'INVALID_IDEMPOTENCY_KEY', 'La clé d’idempotence');
  const note = requiredText(reason, 8, 240, 'INVALID_REASON', 'Le motif');
  return database.transaction(() => {
    requireActiveAdmin(database, submittedByUserId);
    const reconciliation = database.prepare('SELECT id, submitted_by_user_id AS submittedByUserId FROM contest_financial_reconciliations WHERE id = ?').get(reconciliationId);
    if (!reconciliation) throw serviceError('RECONCILIATION_NOT_FOUND', 'Rapprochement introuvable.');
    const approved = database.prepare(`
      SELECT 1 FROM contest_financial_reconciliation_reviews
      WHERE reconciliation_id = ? AND decision = 'approved' LIMIT 1
    `).get(reconciliationId);
    if (approved) throw serviceError('RECONCILIATION_ALREADY_APPROVED', 'Un rapprochement approuvé ne peut pas être remplacé.');
    const existing = database.prepare(`
      SELECT id, revision, evidence_reference AS evidenceReference,
        evidence_sha256 AS evidenceSha256, revision_reason AS revisionReason,
        submitted_by_user_id AS submittedByUserId
      FROM contest_financial_evidence WHERE reconciliation_id = ? AND idempotency_key = ?
    `).get(reconciliationId, key);
    if (existing) {
      if (existing.evidenceReference === proofReference && existing.evidenceSha256 === digest
        && existing.revisionReason === note && existing.submittedByUserId === submittedByUserId) {
        return { id: existing.id, reconciliationId, revision: existing.revision, created: false };
      }
      throw serviceError('IDEMPOTENCY_CONFLICT', 'Cette clé de preuve désigne déjà une autre révision.');
    }
    const revision = database.prepare('SELECT COALESCE(MAX(revision), 0) AS revision FROM contest_financial_evidence WHERE reconciliation_id = ?').get(reconciliationId).revision + 1;
    const evidenceId = randomUUID();
    const submittedAt = new Date(now).toISOString();
    database.prepare(`
      INSERT INTO contest_financial_evidence (
        id, reconciliation_id, revision, evidence_reference, evidence_sha256,
        idempotency_key, revision_reason, submitted_by_user_id, submitted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(evidenceId, reconciliationId, revision, proofReference, digest, key, note, submittedByUserId, submittedAt);
    appendAudit(database, {
      actorUserId: submittedByUserId, action: 'finance.reconciliation_evidence_updated',
      targetKind: 'financial_reconciliation', targetId: reconciliationId,
      reason: note, requestId,
    });
    return { id: evidenceId, reconciliationId, revision, created: true, submittedAt };
  }).immediate();
}

export function reviewFinancialReconciliation(database, {
  reconciliationId, evidenceId, decision, reason, reviewerUserId, requestId, now = Date.now(),
}) {
  reconciliationId = requiredIdentifier(reconciliationId, 'L’identifiant de rapprochement');
  evidenceId = requiredIdentifier(evidenceId, 'L’identifiant de version de preuve');
  reviewerUserId = requiredIdentifier(reviewerUserId, 'L’identifiant du réviseur');
  if (!['approved', 'rejected'].includes(decision)) throw serviceError('INVALID_RECONCILIATION_DECISION', 'La décision doit être approved ou rejected.');
  const reviewReason = requiredText(reason, 8, 240, 'INVALID_REASON', 'Le motif de revue');
  return database.transaction(() => {
    requireActiveAdmin(database, reviewerUserId);
    const reconciliation = database.prepare(`
      SELECT id, contest_id AS contestId, submitted_by_user_id AS submittedByUserId
      FROM contest_financial_reconciliations WHERE id = ?
    `).get(reconciliationId);
    if (!reconciliation) throw serviceError('RECONCILIATION_NOT_FOUND', 'Rapprochement introuvable.');
    const evidence = database.prepare(`
      SELECT id, submitted_by_user_id AS submittedByUserId, revision
      FROM contest_financial_evidence WHERE id = ? AND reconciliation_id = ?
    `).get(evidenceId, reconciliationId);
    if (!evidence) throw serviceError('EVIDENCE_NOT_FOUND', 'La version de justificatif ne correspond pas à ce rapprochement.');
    const existingReview = database.prepare(`
      SELECT id, reviewer_user_id AS reviewerUserId, decision, reason, reviewed_at AS reviewedAt
      FROM contest_financial_reconciliation_reviews WHERE evidence_id = ?
    `).get(evidence.id);
    if (existingReview) {
      if (existingReview.reviewerUserId === reviewerUserId && existingReview.decision === decision
        && existingReview.reason === reviewReason) {
        return {
          id: existingReview.id, reconciliationId, contestId: reconciliation.contestId,
          evidenceId: evidence.id, decision, reviewedAt: existingReview.reviewedAt,
          created: false,
          availableCents: decision === 'approved' ? getVerifiedFundingSummary(database, reconciliation.contestId).availableCents : null,
        };
      }
      throw serviceError('RECONCILIATION_ALREADY_REVIEWED', 'Cette révision de preuve a déjà reçu une décision.');
    }
    const currentEvidence = database.prepare(`
      SELECT id FROM contest_financial_evidence WHERE reconciliation_id = ? ORDER BY revision DESC LIMIT 1
    `).get(reconciliationId);
    if (!currentEvidence || currentEvidence.id !== evidence.id) {
      throw serviceError('EVIDENCE_REVISION_CHANGED', 'Le justificatif a changé depuis son affichage; recharge les données avant la revue.');
    }
    if (reviewerUserId === reconciliation.submittedByUserId || reviewerUserId === evidence.submittedByUserId) {
      throw serviceError('INDEPENDENT_REVIEW_REQUIRED', 'Le déposant de l’opération ou de la preuve ne peut pas l’approuver.');
    }
    if (database.prepare(`SELECT 1 FROM contest_financial_reconciliation_reviews WHERE reconciliation_id = ? AND decision = 'approved'`).get(reconciliationId)) {
      throw serviceError('RECONCILIATION_ALREADY_APPROVED', 'Le rapprochement est déjà approuvé.');
    }
    const id = randomUUID();
    const reviewedAt = new Date(now).toISOString();
    database.prepare(`
      INSERT INTO contest_financial_reconciliation_reviews (
        id, reconciliation_id, evidence_id, reviewer_user_id, decision, reason, reviewed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, reconciliationId, evidence.id, reviewerUserId, decision, reviewReason, reviewedAt);
    appendAudit(database, {
      actorUserId: reviewerUserId, action: `finance.reconciliation_${decision}`,
      targetKind: 'financial_reconciliation', targetId: reconciliationId,
      reason: reviewReason, requestId,
    });
    return {
      id, reconciliationId, contestId: reconciliation.contestId,
      evidenceId: evidence.id, decision, reviewedAt, created: true,
      availableCents: decision === 'approved' ? getVerifiedFundingSummary(database, reconciliation.contestId).availableCents : null,
    };
  }).immediate();
}

export function fundCycleRewards(database, {
  contestId, actorUserId, reason, requestId, now = Date.now(),
}) {
  contestId = requiredIdentifier(contestId, 'L’identifiant du cycle');
  actorUserId = requiredIdentifier(actorUserId, 'L’identifiant de l’administrateur');
  const allocationReason = requiredText(reason, 8, 240, 'INVALID_REASON', 'Le motif d’allocation');
  return database.transaction(() => {
    requireActiveAdmin(database, actorUserId);
    const contest = database.prepare("SELECT id, cycle_number AS cycleNumber, phase FROM leaderboard_contests WHERE id = ?").get(contestId);
    if (!contest || contest.phase !== 'finalized') throw serviceError('CYCLE_NOT_FINALIZED', 'Les récompenses ne peuvent être réservées qu’après finalisation humaine du cycle.');
    const payouts = database.prepare(`
      SELECT id, user_id AS userId, position, amount_cents AS amountCents, state
      FROM contest_payouts WHERE contest_id = ? ORDER BY position ASC
    `).all(contestId);
    if (!payouts.length) throw serviceError('NO_REWARDS_TO_FUND', 'Aucune récompense finalisée n’existe pour ce cycle.');
    if (payouts.some((payout) => payout.state === 'paid' || payout.state === 'processing')) {
      throw serviceError('PAYMENTS_DISABLED', 'Un état de paiement réel est interdit dans cette version.');
    }

    const payoutFunding = (payoutId) => database.prepare(`
      SELECT
        COALESCE((SELECT SUM(amount_cents) FROM contest_reward_funding_allocations WHERE payout_id = ?), 0)
        + COALESCE((SELECT SUM(amount_cents) FROM contest_cycle_funding_payout_allocations WHERE payout_id = ?), 0) AS amount
    `).get(payoutId, payoutId).amount;
    const outstanding = payouts.reduce((sum, payout) => {
      const funded = payoutFunding(payout.id);
      if (funded > payout.amountCents || (payout.state === 'validated' && funded !== payout.amountCents)) {
        throw serviceError('FUNDING_INVARIANT_BROKEN', 'Une récompense ne correspond pas à ses allocations vérifiées.');
      }
      return sum + payout.amountCents - funded;
    }, 0);
    const allocationCount = () => database.prepare(`
      SELECT
        (SELECT COUNT(*) FROM contest_reward_funding_allocations WHERE contest_id = ?)
        + (SELECT COUNT(*) FROM contest_cycle_funding_payout_allocations WHERE contest_id = ?) AS count
    `).get(contestId, contestId).count;
    if (!outstanding) {
      return { contestId, cycleNumber: contest.cycleNumber, fundedCents: 0, created: false, allocationCount: allocationCount() };
    }

    const currentFunding = getVerifiedFundingSummary(database, contestId);
    if (currentFunding.reservationShortfallCents > 0 || currentFunding.allocatedShortfallCents > 0) {
      throw serviceError('INSUFFICIENT_VERIFIED_FUNDS', 'Une contrepassation a rendu une réservation ou une allocation insuffisante; aucune nouvelle allocation n’est effectuée avant intervention humaine.');
    }

    const sources = [
      ...approvedCycleFundingReservationBalances(database, contestId).map((row) => ({
        ...row, kind: 'pool', id: row.reservationId,
      })),
      ...approvedReconciliationBalances(database, contestId).map((row) => ({ ...row, kind: 'cycle' })),
    ].filter((row) => row.availableCents > 0);
    const totalAvailable = sources.reduce((sum, row) => sum + row.availableCents, 0);
    if (totalAvailable < outstanding) {
      throw serviceError('INSUFFICIENT_VERIFIED_FUNDS', 'Les fonds encaissés, vérifiés et réservés à ce cycle ne couvrent pas toutes les récompenses en attente.');
    }

    const timestamp = new Date(now).toISOString();
    let sourceIndex = 0;
    for (const payout of payouts) {
      let needed = payout.amountCents - payoutFunding(payout.id);
      if (needed <= 0) continue;
      if (payout.state !== 'waiting_funds') throw serviceError('PAYOUT_STATE_INVALID', 'Seule une récompense en attente de financement peut être allouée.');
      while (needed > 0) {
        const source = sources[sourceIndex];
        if (!source || source.availableCents <= 0) {
          sourceIndex += 1;
          continue;
        }
        const allocation = Math.min(needed, source.availableCents);
        const allocationId = randomUUID();
        const key = `fund:${contestId}:${payout.id}:${source.kind}:${source.id}`;
        if (source.kind === 'pool') {
          database.prepare(`
            INSERT INTO contest_cycle_funding_payout_allocations (
              id, contest_id, payout_id, reservation_id, amount_cents,
              idempotency_key, allocated_by_user_id, allocated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `).run(allocationId, contestId, payout.id, source.reservationId, allocation, key, actorUserId, timestamp);
        } else {
          database.prepare(`
            INSERT INTO contest_reward_funding_allocations (
              id, contest_id, payout_id, reconciliation_id, amount_cents,
              idempotency_key, allocated_by_user_id, allocated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `).run(allocationId, contestId, payout.id, source.id, allocation, key, actorUserId, timestamp);
        }
        const completesPayout = allocation === needed;
        database.prepare(`
          INSERT INTO contest_payout_history (
            id, payout_id, contest_id, actor_user_id, from_state, to_state,
            amount_cents, provider_reference, reason, occurred_at
          ) VALUES (?, ?, ?, ?, 'waiting_funds', ?, ?, ?, ?, ?)
        `).run(randomUUID(), payout.id, contestId, actorUserId,
          completesPayout ? 'validated' : 'waiting_funds', allocation,
          source.externalReference, `Affectation de fonds encaissés, prouvés et réservés. ${allocationReason}`, timestamp);
        source.availableCents -= allocation;
        needed -= allocation;
        if (source.availableCents === 0) sourceIndex += 1;
      }
      database.prepare(`
        UPDATE contest_payouts SET state = 'validated',
          reason = 'Budget alloué depuis un fonds global vérifié et réservé; aucun paiement envoyé.',
          updated_at = ? WHERE id = ? AND state = 'waiting_funds'
      `).run(timestamp, payout.id);
    }
    appendAudit(database, {
      actorUserId, action: 'finance.rewards_funded', targetKind: 'contest', targetId: contestId,
      reason: allocationReason, requestId,
    });
    return { contestId, cycleNumber: contest.cycleNumber, fundedCents: outstanding, created: true, allocationCount: allocationCount() };
  }).immediate();
}

function mergeProviderCycle(map, { contestId, cycleNumber, providerId, provider, currencyCode }) {
  const key = `${contestId}:${providerId}:${currencyCode}`;
  if (!map.has(key)) map.set(key, {
    contestId, cycleNumber, providerId, provider, currencyCode,
    validatedVideos: 0, estimatedMinorUnits: 0, confirmedMinorUnits: 0, collectedMinorUnits: 0,
  });
  return map.get(key);
}

export function getAdminFinancialOverview(database) {
  const revenueEntries = database.prepare(`
    SELECT entries.id, entries.attempt_id AS attemptId, entries.stage,
      entries.entry_type AS entryType, entries.amount_minor_units AS amountMinorUnits,
      entries.currency_code AS currencyCode, entries.external_reference AS externalReference,
      entries.idempotency_key AS idempotencyKey, entries.source_entry_id AS sourceEntryId,
      entries.reason, entries.recorded_at AS recordedAt,
      attempts.contest_id AS contestId, contests.cycle_number AS cycleNumber,
      entries.provider_id AS providerId, providers.display_name AS provider
    FROM video_ad_revenue_entries AS entries
    JOIN video_ad_attempts AS attempts ON attempts.id = entries.attempt_id
    JOIN leaderboard_contests AS contests ON contests.id = attempts.contest_id
    JOIN advertising_providers AS providers ON providers.id = entries.provider_id
    WHERE entries.stage IN ('estimated', 'confirmed')
    ORDER BY entries.recorded_at DESC, entries.id DESC LIMIT 500
  `).all();
  const revenueAggregates = database.prepare(`
    SELECT entries.provider_id AS providerId, providers.display_name AS provider,
      attempts.contest_id AS contestId, contests.cycle_number AS cycleNumber,
      entries.currency_code AS currencyCode,
      COALESCE(SUM(CASE WHEN entries.stage = 'estimated' THEN entries.amount_minor_units ELSE 0 END), 0) AS estimatedMinorUnits,
      COALESCE(SUM(CASE WHEN entries.stage = 'confirmed' THEN entries.amount_minor_units ELSE 0 END), 0) AS confirmedMinorUnits
    FROM video_ad_revenue_entries AS entries
    JOIN video_ad_attempts AS attempts ON attempts.id = entries.attempt_id
    JOIN leaderboard_contests AS contests ON contests.id = attempts.contest_id
    JOIN advertising_providers AS providers ON providers.id = entries.provider_id
    WHERE entries.stage IN ('estimated', 'confirmed')
    GROUP BY entries.provider_id, attempts.contest_id, entries.currency_code
  `).all();
  const reconciliations = reconciliationRows(database);
  const fundingPoolReconciliations = fundingPoolReconciliationRows(database);
  const receiptReversals = financialReceiptReversalRows(database);
  const fundingPoolSummary = getVerifiedFundingPoolSummary(database);
  const cycleAllocations = database.prepare(`
    SELECT allocations.id, allocations.contest_id AS contestId,
      contests.cycle_number AS cycleNumber, allocations.payout_id AS payoutId,
      payouts.user_id AS userId, users.pseudonym, allocations.reconciliation_id AS reconciliationId,
      reconciliations.provider_id AS providerId, providers.display_name AS provider,
      allocations.amount_cents AS amountCents, allocations.allocated_by_user_id AS allocatedByUserId,
      allocations.allocated_at AS allocatedAt, allocations.idempotency_key AS idempotencyKey,
      payouts.position
    FROM contest_reward_funding_allocations AS allocations
    JOIN leaderboard_contests AS contests ON contests.id = allocations.contest_id
    JOIN contest_payouts AS payouts ON payouts.id = allocations.payout_id
    JOIN users ON users.id = payouts.user_id
    JOIN contest_financial_reconciliations AS reconciliations ON reconciliations.id = allocations.reconciliation_id
    JOIN advertising_providers AS providers ON providers.id = reconciliations.provider_id
  `).all();
  const poolAllocations = database.prepare(`
    SELECT allocations.id, allocations.contest_id AS contestId,
      contests.cycle_number AS cycleNumber, allocations.payout_id AS payoutId,
      payouts.user_id AS userId, users.pseudonym,
      reservations.reconciliation_id AS reconciliationId,
      reconciliations.provider_id AS providerId, providers.display_name AS provider,
      allocations.amount_cents AS amountCents, allocations.allocated_by_user_id AS allocatedByUserId,
      allocations.allocated_at AS allocatedAt, allocations.idempotency_key AS idempotencyKey,
      payouts.position
    FROM contest_cycle_funding_payout_allocations AS allocations
    JOIN leaderboard_contests AS contests ON contests.id = allocations.contest_id
    JOIN contest_payouts AS payouts ON payouts.id = allocations.payout_id
    JOIN users ON users.id = payouts.user_id
    JOIN contest_cycle_funding_reservations AS reservations ON reservations.id = allocations.reservation_id
    JOIN contest_funding_pool_reconciliations AS reconciliations ON reconciliations.id = reservations.reconciliation_id
    JOIN advertising_providers AS providers ON providers.id = reconciliations.provider_id
  `).all();
  const allocations = [...cycleAllocations, ...poolAllocations]
    .sort((a, b) => String(b.allocatedAt).localeCompare(String(a.allocatedAt)) || a.id.localeCompare(b.id))
    .slice(0, 500);
  const videosByProviderCycle = database.prepare(`
    SELECT events.contest_id AS contestId, contests.cycle_number AS cycleNumber,
      events.provider_id AS providerId, providers.display_name AS provider,
      COUNT(*) AS validatedVideos
    FROM contest_ad_events AS events
    JOIN leaderboard_contests AS contests ON contests.id = events.contest_id
    JOIN advertising_providers AS providers ON providers.id = events.provider_id
    WHERE events.kind = 'video_ad' AND events.state = 'accepted'
      AND NOT EXISTS (SELECT 1 FROM contest_counter_adjustments WHERE source_event_id = events.id)
      AND NOT EXISTS (SELECT 1 FROM contest_ad_event_reversals WHERE source_event_id = events.id)
    GROUP BY events.contest_id, events.provider_id
  `).all();

  const providerCycleMap = new Map();
  for (const row of revenueAggregates) {
    const aggregate = mergeProviderCycle(providerCycleMap, row);
    aggregate.estimatedMinorUnits += row.estimatedMinorUnits;
    aggregate.confirmedMinorUnits += row.confirmedMinorUnits;
  }
  for (const row of videosByProviderCycle) {
    const aggregate = mergeProviderCycle(providerCycleMap, { ...row, currencyCode: 'EUR' });
    aggregate.validatedVideos += row.validatedVideos;
  }
  for (const row of reconciliations) {
    if (row.decision === 'approved') {
      const aggregate = mergeProviderCycle(providerCycleMap, { ...row, currencyCode: row.currencyCode });
      aggregate.collectedMinorUnits += row.netAmountCents;
    }
  }
  const providerCycle = [...providerCycleMap.values()].sort((a, b) => a.cycleNumber - b.cycleNumber || a.provider.localeCompare(b.provider) || a.currencyCode.localeCompare(b.currencyCode));

  const totalsMap = new Map();
  const totalsFor = (currencyCode) => {
    if (!totalsMap.has(currencyCode)) totalsMap.set(currencyCode, {
      currencyCode, estimatedMinorUnits: 0, confirmedMinorUnits: 0, collectedMinorUnits: 0,
    });
    return totalsMap.get(currencyCode);
  };
  for (const entry of revenueAggregates) {
    const totals = totalsFor(entry.currencyCode);
    totals.estimatedMinorUnits += entry.estimatedMinorUnits;
    totals.confirmedMinorUnits += entry.confirmedMinorUnits;
  }
  for (const reconciliation of reconciliations) {
    if (reconciliation.decision === 'approved') totalsFor(reconciliation.currencyCode).collectedMinorUnits += reconciliation.netAmountCents;
  }
  for (const reconciliation of fundingPoolReconciliations) {
    if (reconciliation.decision === 'approved') totalsFor(reconciliation.currencyCode).collectedMinorUnits += reconciliation.netAmountCents;
  }
  const revenueTotals = [...totalsMap.values()].sort((a, b) => a.currencyCode.localeCompare(b.currencyCode));

  const cycles = database.prepare(`
    SELECT contests.id AS contestId, contests.cycle_number AS cycleNumber, contests.phase,
      contests.target_video_ads AS targetVideoAds, contests.validated_video_ads AS validatedVideos,
      funding.budget_required_cents AS requiredCents
    FROM leaderboard_contests AS contests
    JOIN contest_funding AS funding ON funding.contest_id = contests.id
    ORDER BY contests.cycle_number DESC
  `).all().map((cycle) => {
    const funding = getVerifiedFundingSummary(database, cycle.contestId, cycle.requiredCents);
    const payouts = database.prepare(`
      SELECT COALESCE(SUM(amount_cents), 0) AS promisedCents,
        COALESCE(SUM(CASE WHEN state = 'paid' THEN amount_cents ELSE 0 END), 0) AS paidCents,
        COALESCE(SUM(CASE WHEN state IN ('waiting_funds', 'pending_verification', 'blocked') THEN amount_cents ELSE 0 END), 0) AS waitingCents
      FROM contest_payouts WHERE contest_id = ?
    `).get(cycle.contestId);
    const fundedCents = funding.allocatedCents;
    const waitingCents = payouts.waitingCents;
    const ineligiblePayoutCount = database.prepare(`
      SELECT COUNT(*) AS count FROM contest_payouts
      WHERE contest_id = ? AND state NOT IN ('waiting_funds', 'validated')
    `).get(cycle.contestId).count;
    return {
      ...cycle, ...funding,
      promisedCents: payouts.promisedCents,
      fundedCents,
      paidCents: payouts.paidCents,
      waitingCents,
      canFundRewards: cycle.phase === 'finalized' && waitingCents > 0
        && funding.availableCents >= waitingCents && ineligiblePayoutCount === 0
        && funding.reservationShortfallCents === 0 && funding.allocatedShortfallCents === 0,
    };
  });

  const reviews = database.prepare(`
    SELECT reviews.id, reviews.reconciliation_id AS reconciliationId,
      reconciliations.contest_id AS contestId, contests.cycle_number AS cycleNumber,
      reviews.evidence_id AS evidenceId, reviews.reviewer_user_id AS reviewerUserId,
      COALESCE(NULLIF(users.pseudonym, ''), users.email) AS reviewer,
      reviews.decision, reviews.reason, reviews.reviewed_at AS reviewedAt
    FROM contest_financial_reconciliation_reviews AS reviews
    JOIN contest_financial_reconciliations AS reconciliations ON reconciliations.id = reviews.reconciliation_id
    JOIN leaderboard_contests AS contests ON contests.id = reconciliations.contest_id
    JOIN users ON users.id = reviews.reviewer_user_id
    ORDER BY reviews.reviewed_at DESC, reviews.id DESC LIMIT 200
  `).all();
  const evidenceHistory = database.prepare(`
    SELECT evidence.id, evidence.reconciliation_id AS reconciliationId,
      reconciliations.contest_id AS contestId, contests.cycle_number AS cycleNumber,
      evidence.revision, evidence.evidence_reference AS evidenceReference,
      evidence.evidence_sha256 AS evidenceSha256, evidence.revision_reason AS revisionReason,
      evidence.submitted_by_user_id AS submittedByUserId,
      COALESCE(NULLIF(users.pseudonym, ''), users.email) AS submittedBy,
      evidence.submitted_at AS submittedAt
    FROM contest_financial_evidence AS evidence
    JOIN contest_financial_reconciliations AS reconciliations ON reconciliations.id = evidence.reconciliation_id
    JOIN leaderboard_contests AS contests ON contests.id = reconciliations.contest_id
    JOIN users ON users.id = evidence.submitted_by_user_id
    ORDER BY evidence.submitted_at DESC, evidence.id DESC LIMIT 200
  `).all();

  const providers = database.prepare(`
    SELECT id, display_name AS name, state, approved_at AS approvedAt,
      rewarded_traffic_authorized_at AS rewardedTrafficAuthorizedAt,
      cash_rewards_authorized_at AS cashRewardsAuthorizedAt
    FROM advertising_providers ORDER BY display_name COLLATE NOCASE
  `).all();
  const alerts = [];
  for (const reconciliation of reconciliations) {
    if (!reconciliation.decision) alerts.push({
      code: 'fund_reconciliation_pending', cycleNumber: reconciliation.cycleNumber,
      reconciliationId: reconciliation.id, message: `Rapprochement ${reconciliation.externalReference} en attente d’une revue indépendante.`,
    });
  }
  for (const reconciliation of fundingPoolReconciliations) {
    if (!reconciliation.decision) alerts.push({
      code: 'funding_pool_reconciliation_pending',
      reconciliationId: reconciliation.id,
      message: `Encaissement global ${reconciliation.externalReference} en attente d’examen indépendant; il ne finance aucun cycle avant approbation.`,
    });
  }
  for (const reversal of receiptReversals) {
    if (!reversal.decision) alerts.push({
      code: 'financial_receipt_reversal_pending',
      cycleNumber: reversal.cycleNumber ?? undefined,
      reconciliationId: reversal.reconciliationId,
      message: `Contrepassation ${reversal.reversalType} de ${reversal.amountCents} centimes sur ${reversal.sourceReference} en attente d’une revue indépendante; ce montant est temporairement exclu des fonds disponibles.`,
    });
  }
  if (fundingPoolSummary.reservationShortfallCents > 0) alerts.push({
    code: 'funding_pool_reservation_shortfall',
    message: `Contrepassations approuvées : ${fundingPoolSummary.reservationShortfallCents} centimes de réservations du pool ne sont plus couverts. Bloquer les nouveaux cycles et demander une intervention humaine; aucune récompense n’a été retirée automatiquement.`,
  });
  if (fundingPoolSummary.pendingReservationExposureCents > 0) alerts.push({
    code: 'funding_pool_pending_reversal_exposure',
    message: `Une contrepassation en attente affecte ${fundingPoolSummary.pendingReservationExposureCents} centimes déjà réservés; le montant est bloqué jusqu’à revue.`,
  });
  for (const cycle of cycles) {
    if (cycle.reservationShortfallCents > 0 || cycle.allocatedShortfallCents > 0) alerts.push({
      code: 'cycle_funding_reversal_shortfall', cycleNumber: cycle.cycleNumber,
      message: `Contrepassation ou exposition de contrepassation : ${cycle.reservationShortfallCents} centimes de réservations et ${cycle.allocatedShortfallCents} centimes d’allocations ne sont plus couverts. Intervention humaine requise; aucune récompense existante n’est retirée automatiquement.`,
    });
  }
  for (const cycle of cycles) {
    const legacy = database.prepare(`
      SELECT funds_verified_cents AS verifiedCents, funds_available_cents AS availableCents
      FROM contest_funding WHERE contest_id = ?
    `).get(cycle.contestId);
    if (legacy && (legacy.verifiedCents > cycle.collectedCents || legacy.availableCents > cycle.availableCents)) {
      alerts.push({
        code: 'legacy_funding_not_reconciled', cycleNumber: cycle.cycleNumber,
        message: 'Valeurs historiques de financement non corroborées par le nouveau registre de rapprochement; ignorées.',
      });
    }
    if (cycle.availableCents < 0) alerts.push({ code: 'funding_balance_negative', cycleNumber: cycle.cycleNumber, message: 'Le registre affiche une allocation supérieure aux fonds rapprochés.' });
    const invalidFundedPayouts = database.prepare(`
      SELECT COUNT(*) AS count FROM contest_payouts AS payouts
      WHERE payouts.contest_id = ? AND payouts.state = 'validated'
        AND COALESCE((SELECT SUM(amount_cents) FROM contest_reward_funding_allocations WHERE payout_id = payouts.id), 0)
          + COALESCE((SELECT SUM(amount_cents) FROM contest_cycle_funding_payout_allocations WHERE payout_id = payouts.id), 0)
          < payouts.amount_cents
    `).get(cycle.contestId).count;
    if (invalidFundedPayouts > 0) alerts.push({ code: 'payout_funding_mismatch', cycleNumber: cycle.cycleNumber, message: `${invalidFundedPayouts} récompense(s) déclarée(s) financée(s) sans allocation complète.` });
    const paymentRows = database.prepare("SELECT COUNT(*) AS count FROM contest_payouts WHERE contest_id = ? AND state IN ('processing', 'paid')").get(cycle.contestId).count;
    if (paymentRows > 0) alerts.push({ code: 'payments_disabled_state_present', cycleNumber: cycle.cycleNumber, message: `${paymentRows} état(s) de paiement nécessitent une vérification manuelle; aucun paiement n’est implémenté.` });
    if (cycle.phase === 'finalized' && cycle.waitingCents > 0 && cycle.availableCents < cycle.waitingCents) {
      alerts.push({ code: 'rewards_funding_insufficient', cycleNumber: cycle.cycleNumber, message: `Fonds vérifiés insuffisants : ${cycle.availableCents} centimes disponibles pour ${cycle.waitingCents} centimes de récompenses en attente.` });
    }
  }
  for (const provider of providers) {
    if (provider.state === 'disabled' || provider.state === 'review') {
      const hasFinancialHistory = revenueAggregates.some((entry) => entry.providerId === provider.id)
        || reconciliations.some((entry) => entry.providerId === provider.id)
        || fundingPoolReconciliations.some((entry) => entry.providerId === provider.id);
      if (hasFinancialHistory) alerts.push({
        code: provider.state === 'disabled' ? 'provider_disabled_with_financial_history' : 'provider_review_with_financial_history',
        providerId: provider.id,
        message: `${provider.name} est en état « ${provider.state} » avec un historique financier; les nouveaux événements restent bloqués, vérifier les règlements en attente.`,
      });
    }
  }
  const missingConversionIdentity = database.prepare(`
    SELECT providers.display_name AS provider, COUNT(*) AS count
    FROM contest_ad_events AS events
    JOIN advertising_providers AS providers ON providers.id = events.provider_id
    WHERE events.state = 'accepted' AND events.kind = 'video_ad'
      AND (events.external_conversion_id IS NULL OR length(trim(events.external_conversion_id)) = 0)
    GROUP BY events.provider_id
  `).all();
  for (const missing of missingConversionIdentity) alerts.push({
    code: 'legacy_conversion_identity_missing',
    message: `${missing.count} événement(s) accepté(s) historiques de ${missing.provider} n’ont pas d’identifiant de conversion exploitable; les doublons ne peuvent pas être déterminés automatiquement.`,
  });
  const duplicateConversions = database.prepare(`
    SELECT provider_id AS providerId, external_conversion_id AS externalConversionId, COUNT(*) AS count
    FROM contest_ad_events WHERE state = 'accepted' AND kind = 'video_ad' AND external_conversion_id IS NOT NULL
    GROUP BY provider_id, external_conversion_id HAVING COUNT(*) > 1
  `).all();
  for (const duplicate of duplicateConversions) alerts.push({
    code: 'legacy_duplicate_conversion', providerId: duplicate.providerId,
    message: `${duplicate.count} événements acceptés historiques partagent une conversion fournisseur; revue manuelle requise.`,
  });

  const operations = [
    ...revenueEntries.map((entry) => ({
      id: `revenue:${entry.id}`, kind: 'revenue', operation: entry.entryType,
      stage: entry.stage, state: 'recorded', contestId: entry.contestId,
      cycleNumber: entry.cycleNumber, providerId: entry.providerId, provider: entry.provider,
      amountMinorUnits: entry.amountMinorUnits, currencyCode: entry.currencyCode,
      reference: entry.externalReference, reason: entry.reason, occurredAt: entry.recordedAt,
    })),
    ...reconciliations.map((entry) => ({
      id: `reconciliation:${entry.id}`, kind: 'reconciliation', operation: 'source_receipt',
      stage: entry.decision === 'approved' ? 'collected' : 'pending_review', state: entry.decision ?? 'pending_review',
      contestId: entry.contestId, cycleNumber: entry.cycleNumber, providerId: entry.providerId,
      provider: entry.provider, amountMinorUnits: entry.amountCents, currencyCode: entry.currencyCode,
      reference: entry.externalReference, reason: entry.reviewReason, occurredAt: entry.submittedAt,
    })),
    ...fundingPoolReconciliations.map((entry) => ({
      id: `funding-pool:${entry.id}`, kind: 'funding_pool_reconciliation', operation: 'source_receipt',
      stage: entry.decision === 'approved' ? 'collected' : 'pending_review', state: entry.decision ?? 'pending_review',
      contestId: null, cycleNumber: null, providerId: entry.providerId,
      provider: entry.provider, amountMinorUnits: entry.amountCents, currencyCode: entry.currencyCode,
      reference: entry.externalReference, reason: entry.reviewReason, occurredAt: entry.submittedAt,
    })),
    ...receiptReversals.map((entry) => ({
      id: `receipt-reversal:${entry.id}`, kind: 'financial_receipt_reversal', operation: entry.reversalType,
      stage: entry.decision === 'approved' ? 'contra_entry' : 'pending_review',
      state: entry.decision ?? 'pending_review', contestId: entry.contestId,
      cycleNumber: entry.cycleNumber, providerId: entry.providerId, provider: entry.provider,
      amountMinorUnits: entry.decision === 'approved' ? -entry.amountCents : null,
      currencyCode: 'EUR', reference: entry.externalReference,
      reason: `${entry.sourceReference} · ${entry.reason}${entry.reviewReason ? ` · Revue : ${entry.reviewReason}` : ''}`,
      occurredAt: entry.reviewedAt ?? entry.submittedAt,
    })),
    ...reviews.map((entry) => ({
      id: `review:${entry.id}`, kind: 'reconciliation_review', operation: entry.decision,
      stage: 'review', state: entry.decision, contestId: entry.contestId,
      cycleNumber: entry.cycleNumber, providerId: null, provider: 'Revue admin',
      amountMinorUnits: null, currencyCode: null, reference: entry.reconciliationId,
      reason: entry.reason, occurredAt: entry.reviewedAt,
    })),
    ...allocations.map((entry) => ({
      id: `allocation:${entry.id}`, kind: 'reward_funding', operation: 'allocation',
      stage: 'funded', state: 'reserved', contestId: entry.contestId,
      cycleNumber: entry.cycleNumber, providerId: entry.providerId, provider: entry.provider,
      amountMinorUnits: entry.amountCents, currencyCode: 'EUR', reference: entry.idempotencyKey,
      reason: `Récompense rang ${entry.position} · ${entry.pseudonym}`, occurredAt: entry.allocatedAt,
    })),
  ].sort((a, b) => String(b.occurredAt).localeCompare(String(a.occurredAt))).slice(0, 300);

  return {
    paymentEnabled: false,
    providers,
    cycles,
    fundingPool: {
      ...fundingPoolSummary,
      reconciliations: fundingPoolReconciliations,
      reversals: receiptReversals.filter((entry) => entry.sourceKind === 'funding_pool'),
    },
    receiptReversals,
    revenueTotals,
    providerCycle,
    reconciliations,
    evidenceHistory,
    reviews,
    allocations,
    operations,
    alerts,
  };
}
