import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeDatabase, openDatabase } from '../db.mjs';
import { createAdminUser } from '../auth.mjs';
import {
  getPrizeForRank,
  recordProviderVideoLifecycleEvent,
  startInitialContest,
} from '../leaderboard-service.mjs';
import {
  createFinancialReconciliation,
  createFundingPoolReconciliation,
  recordProviderRevenueEntry,
  reviewFundingPoolReconciliation,
} from '../financial-service.mjs';

if (process.env.TAKECASH_SYNTHETIC_PREVIEW !== 'true' || process.env.NODE_ENV === 'production') {
  throw new Error('Refusing to seed: set TAKECASH_SYNTHETIC_PREVIEW=true in non-production mode.');
}

const tempDirectory = mkdtempSync(path.join(os.tmpdir(), 'takecash-synthetic-preview-'));
const databasePath = path.join(tempDirectory, 'takecash.sqlite');
const database = openDatabase(databasePath);
const submitterPassword = randomBytes(24).toString('base64url');
const reviewerPassword = randomBytes(24).toString('base64url');
const now = Date.now();
const timestamp = new Date(now).toISOString();
const providerId = 'synthetic-only-provider';
const finalizedContestId = 'synthetic-only-finalized-cycle';

function insertSyntheticMember(id, email, pseudonym, createdAt = timestamp) {
  database.prepare(`
    INSERT INTO users (
      id, email, pseudonym, password_salt, password_hash,
      password_n, password_r, password_p, role, state, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 32768, 8, 1, 'member', 'active', ?, ?)
  `).run(id, email, pseudonym, randomBytes(16), randomBytes(32), createdAt, createdAt);
}

function assertAccepted(result, label) {
  if (!result?.accepted) throw new Error(`Synthetic fixture setup failed at ${label}: ${result?.reason ?? 'unknown error'}`);
}

try {
  const submitter = await createAdminUser(database, {
    email: 'synthetic.submitter@takecash.test', password: submitterPassword,
    pseudonym: 'SYNTHÉTIQUE · DÉPOSANT',
  });
  const reviewer = await createAdminUser(database, {
    email: 'synthetic.reviewer@takecash.test', password: reviewerPassword,
    pseudonym: 'SYNTHÉTIQUE · RÉVISEUR',
  });
  const providerTimestamp = new Date(now - 60_000).toISOString();
  database.prepare(`
    INSERT INTO advertising_providers (
      id, display_name, state, rewarded_traffic_authorized_at, cash_rewards_authorized_at,
      approved_by_user_id, approved_at, created_at
    ) VALUES (?, '[SYNTHÉTIQUE] Fournisseur de test — aucun service connecté', 'approved', ?, ?, ?, ?, ?)
  `).run(providerId, providerTimestamp, providerTimestamp, submitter.id, providerTimestamp, providerTimestamp);

  const cycleStartedAt = new Date(now - 3 * 24 * 60 * 60 * 1000).toISOString();
  const targetReachedAt = new Date(now - 30 * 60 * 60 * 1000).toISOString();
  const reviewEndsAt = new Date(now - 6 * 60 * 60 * 1000).toISOString();
  const finalizedAt = new Date(now - 60 * 60 * 1000).toISOString();
  database.prepare(`
    INSERT INTO leaderboard_contests (
      id, cycle_number, target_video_ads, validated_video_ads, phase,
      started_at, target_reached_at, review_ends_at, finalized_at, created_at
    ) VALUES (?, 1, 1500000, 1500000, 'finalized', ?, ?, ?, ?, ?)
  `).run(finalizedContestId, cycleStartedAt, targetReachedAt, reviewEndsAt, finalizedAt, cycleStartedAt);
  database.prepare(`
    INSERT INTO contest_funding (
      contest_id, budget_required_cents, funds_verified_cents, funds_available_cents,
      funds_reserved_cents, updated_at
    ) VALUES (?, 346500, 0, 0, 0, ?)
  `).run(finalizedContestId, finalizedAt);
  const finalSnapshotId = 'synthetic-only-final-snapshot';
  database.prepare(`
    INSERT INTO leaderboard_snapshots (
      id, contest_id, kind, revision, generated_at, generated_by_user_id, rules_version
    ) VALUES (?, ?, 'final', 1, ?, ?, 'synthetic-preview-only-v1')
  `).run(finalSnapshotId, finalizedContestId, finalizedAt, submitter.id);

  const insertSnapshotRow = database.prepare(`
    INSERT INTO leaderboard_snapshot_rows (
      snapshot_id, user_id, position, pseudonym_snapshot,
      validated_video_ads, prize_cents, tie_break_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertPayout = database.prepare(`
    INSERT INTO contest_payouts (
      id, contest_id, user_id, final_snapshot_id, position, amount_cents,
      state, reason, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'waiting_funds', 'SYNTHÉTIQUE — aucune récompense réelle ni aucun paiement.', ?, ?)
  `);
  const insertPayoutHistory = database.prepare(`
    INSERT INTO contest_payout_history (
      id, payout_id, contest_id, actor_user_id, from_state, to_state,
      amount_cents, provider_reference, reason, occurred_at
    ) VALUES (?, ?, ?, ?, NULL, 'waiting_funds', ?, NULL, ?, ?)
  `);
  for (let position = 1; position <= 100; position += 1) {
    const sequence = String(position).padStart(3, '0');
    const userId = `synthetic-only-winner-${sequence}`;
    const winnerPseudonym = `SYNTHÉTIQUE · TEST ${sequence}`;
    const tieBreakAt = new Date(Date.parse(finalizedAt) - position * 1_000).toISOString();
    insertSyntheticMember(userId, `synthetic-winner-${sequence}@takecash.test`, winnerPseudonym, tieBreakAt);
    const videoCount = 15_000;
    const prizeCents = getPrizeForRank(position);
    insertSnapshotRow.run(finalSnapshotId, userId, position, winnerPseudonym, videoCount, prizeCents, tieBreakAt);
    const payoutId = `synthetic-only-payout-${sequence}`;
    insertPayout.run(payoutId, finalizedContestId, userId, finalSnapshotId,
      position, prizeCents, finalizedAt, finalizedAt);
    insertPayoutHistory.run(randomUUID(), payoutId, finalizedContestId, submitter.id,
      prizeCents, 'SYNTHÉTIQUE — fixture de test isolée, aucun paiement envoyé.', finalizedAt);
  }

  const poolReconciliation = createFundingPoolReconciliation(database, {
    providerId,
    amountCents: 346_500,
    externalReference: 'SYNTHETIC-POOL-TRANSFER-001-NOT-REAL',
    idempotencyKey: 'synthetic-preview-pool-reconciliation-001',
    evidenceReference: 'SYNTHETIC ONLY / no-file / not-a-bank-receipt',
    evidenceSha256: createHash('sha256').update('SYNTHETIC ONLY — cycle-start funding fixture.').digest('hex'),
    evidenceReason: 'SYNTHÉTIQUE uniquement; aucun encaissement ou justificatif réel.',
    submittedByUserId: submitter.id,
    requestId: 'synthetic-preview-seed-pool-reconciliation',
    now,
  });
  if (!poolReconciliation.created || poolReconciliation.state !== 'pending_review') {
    throw new Error('Synthetic pool reconciliation fixture was not created.');
  }
  reviewFundingPoolReconciliation(database, {
    reconciliationId: poolReconciliation.id,
    evidenceId: poolReconciliation.evidenceId,
    decision: 'approved',
    reason: 'Fixture synthétique isolée; aucune transaction réelle.',
    reviewerUserId: reviewer.id,
    requestId: 'synthetic-preview-review-pool-reconciliation',
    now,
  });
  const activeContest = startInitialContest(database, reviewer.id, 'synthetic-preview-start-funded-cycle');
  const activeStartedAt = activeContest.startedAt;

  const syntheticMemberId = 'synthetic-only-current-member';
  insertSyntheticMember(syntheticMemberId, 'synthetic.member@takecash.test', 'SYNTHÉTIQUE · TEST MEMBRE', activeStartedAt);
  const eventNow = Date.now();
  const eventBase = eventNow - 5_000;
  const payloadHash = (value) => createHash('sha256').update(`SYNTHETIC ONLY: ${value}`).digest('hex');
  const event = (state, externalAttemptId, externalEventId, offsetMs, extra = {}) => ({
    providerId,
    userId: syntheticMemberId,
    externalAttemptId,
    externalEventId,
    state,
    providerOccurredAt: new Date(eventBase + offsetMs).toISOString(),
    signatureVerifiedAt: new Date(eventBase + offsetMs + 100).toISOString(),
    payloadSha256: payloadHash(externalEventId),
    ...extra,
  });

  assertAccepted(recordProviderVideoLifecycleEvent(database,
    event('started', 'synthetic-attempt-001', 'synthetic-event-started-001', 0), { now: eventNow }), 'video started');
  assertAccepted(recordProviderVideoLifecycleEvent(database,
    event('completed', 'synthetic-attempt-001', 'synthetic-event-completed-001', 1_000), { now: eventNow }), 'video completed');
  assertAccepted(recordProviderVideoLifecycleEvent(database,
    event('validated', 'synthetic-attempt-001', 'synthetic-event-validated-001', 2_000, {
      externalConversionId: 'SYNTHETIC-CONVERSION-001',
      providerConfirmedAt: new Date(eventBase + 2_050).toISOString(),
    }), { now: eventNow }), 'video validated');
  assertAccepted(recordProviderVideoLifecycleEvent(database,
    event('started', 'synthetic-attempt-rejected-001', 'synthetic-event-rejected-start-001', 2_500), { now: eventNow }), 'rejected video started');
  assertAccepted(recordProviderVideoLifecycleEvent(database,
    event('rejected', 'synthetic-attempt-rejected-001', 'synthetic-event-rejected-001', 3_000, {
      reason: 'SYNTHÉTIQUE — publicité refusée pour exercice de test.',
    }), { now: eventNow }), 'video rejected');

  const attemptId = database.prepare(`
    SELECT id FROM video_ad_attempts WHERE provider_id = ? AND external_attempt_id = ?
  `).get(providerId, 'synthetic-attempt-001').id;
  recordProviderRevenueEntry(database, {
    attemptId, providerId, stage: 'estimated', amountMinorUnits: 12_345, currencyCode: 'EUR',
    externalReference: 'SYNTHETIC-ESTIMATE-001', idempotencyKey: 'synthetic-estimate-001',
    requestId: 'synthetic-preview-seed-estimate', now: eventNow,
  });
  recordProviderRevenueEntry(database, {
    attemptId, providerId, stage: 'confirmed', amountMinorUnits: 9_876, currencyCode: 'EUR',
    externalReference: 'SYNTHETIC-CONFIRMED-001', idempotencyKey: 'synthetic-confirmed-001',
    requestId: 'synthetic-preview-seed-confirmed', now: eventNow,
  });

  const evidenceDigest = createHash('sha256')
    .update('SYNTHETIC ONLY — this is not a receipt or proof of a real transfer.')
    .digest('hex');
  const reconciliation = createFinancialReconciliation(database, {
    contestId: finalizedContestId,
    providerId,
    amountCents: 346_500,
    externalReference: 'SYNTHETIC-TRANSFER-001-NOT-REAL',
    idempotencyKey: 'synthetic-preview-reconciliation-001',
    evidenceReference: 'SYNTHETIC ONLY / no-file / not-a-bank-receipt',
    evidenceSha256: evidenceDigest,
    evidenceReason: 'SYNTHÉTIQUE uniquement; aucune transaction ou pièce réelle.',
    submittedByUserId: submitter.id,
    requestId: 'synthetic-preview-seed-reconciliation',
    now: eventNow,
  });
  if (!reconciliation.created || reconciliation.state !== 'pending_review') {
    throw new Error('Synthetic pending reconciliation fixture was not created.');
  }

  console.log(JSON.stringify({
    label: 'SYNTHETIC TEST ONLY — isolated temporary database; no real provider, receipt, income or payment.',
    databasePath,
    previewAccounts: [
      { role: 'admin submitter', email: 'synthetic.submitter@takecash.test', password: submitterPassword },
      { role: 'admin independent reviewer', email: 'synthetic.reviewer@takecash.test', password: reviewerPassword },
    ],
    seededViews: ['public leaderboard with a synthetically funded cycle', 'synthetic accepted and rejected video events', 'estimated and confirmed revenue', 'pending cycle-specific synthetic reconciliation', 'approved synthetic pool receipt already reserved for cycle 2', '100 waiting synthetic reward fixtures'],
  }, null, 2));
} finally {
  closeDatabase(database);
}
