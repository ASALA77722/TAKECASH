import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { closeDatabase, openDatabase } from '../db.mjs';
import { createApiServer } from '../http.mjs';
import {
  createFinancialReceiptReversal,
  createFinancialReconciliation,
  createFundingPoolReconciliation,
  fundCycleRewards,
  getAdminFinancialOverview,
  getVerifiedFundingPoolSummary,
  getVerifiedFundingSummary,
  reviewFinancialReceiptReversal,
  reviewFinancialReconciliation,
  reviewFundingPoolReconciliation,
} from '../financial-service.mjs';
import { getPrizeForRank, startInitialContest } from '../leaderboard-service.mjs';

const CYCLE_BUDGET_CENTS = 346_500;

function insertAdmin(database, id) {
  const timestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO users (
      id, email, pseudonym, password_salt, password_hash,
      password_n, password_r, password_p, role, state, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 32768, 8, 1, 'admin', 'active', ?, ?)
  `).run(id, `${id}@example.test`, id, Buffer.alloc(16, 11), Buffer.alloc(32, 12), timestamp, timestamp);
}

function insertMember(database, id) {
  const timestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO users (
      id, email, pseudonym, password_salt, password_hash,
      password_n, password_r, password_p, role, state, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 32768, 8, 1, 'member', 'active', ?, ?)
  `).run(id, `${id}@example.test`, id.slice(0, 40), Buffer.alloc(16, 13), Buffer.alloc(32, 14), timestamp, timestamp);
}

function insertApprovedProvider(database, providerId, approvingAdminId) {
  const timestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO advertising_providers (
      id, display_name, state, rewarded_traffic_authorized_at,
      cash_rewards_authorized_at, approved_by_user_id, approved_at, created_at
    ) VALUES (?, 'Synthetic provider — offline fixture', 'approved', ?, ?, ?, ?, ?)
  `).run(providerId, timestamp, timestamp, approvingAdminId, timestamp, timestamp);
}

function createApprovedPoolReceipt(database, {
  suffix, amountCents = CYCLE_BUDGET_CENTS, submitterId, reviewerId, providerId,
}) {
  insertApprovedProvider(database, providerId, reviewerId);
  const receipt = createFundingPoolReconciliation(database, {
    providerId,
    amountCents,
    externalReference: `synthetic-pool-receipt-${suffix}`,
    idempotencyKey: `synthetic-pool-key-${suffix}`,
    evidenceReference: `test-fixture://${suffix}/receipt.pdf`,
    evidenceSha256: 'c'.repeat(64),
    evidenceReason: 'Synthetic evidence reference used only by an isolated test.',
    submittedByUserId: submitterId,
    requestId: `synthetic-pool-submit-${suffix}`,
  });
  reviewFundingPoolReconciliation(database, {
    reconciliationId: receipt.id,
    evidenceId: receipt.evidenceId,
    decision: 'approved',
    reason: 'Independent synthetic receipt review.',
    reviewerUserId: reviewerId,
    requestId: `synthetic-pool-review-${suffix}`,
  });
  return receipt;
}

function setupCycleReceipt(database, suffix, { poolAmountCents = CYCLE_BUDGET_CENTS, cycleReceiptAmountCents = 60_000 } = {}) {
  const ids = {
    starter: `reverse-starter-${suffix}`,
    poolSubmitter: `reverse-pool-submitter-${suffix}`,
    poolReviewer: `reverse-pool-reviewer-${suffix}`,
    reversalSubmitter: `reverse-submitter-${suffix}`,
    reversalReviewer: `reverse-reviewer-${suffix}`,
    cycleReceiptSubmitter: `reverse-cycle-submitter-${suffix}`,
    cycleReceiptReviewer: `reverse-cycle-reviewer-${suffix}`,
    provider: `reverse-provider-${suffix}`,
  };
  for (const id of Object.values(ids)) insertAdmin(database, id);
  const poolReceipt = createApprovedPoolReceipt(database, {
    suffix, amountCents: poolAmountCents,
    submitterId: ids.poolSubmitter, reviewerId: ids.poolReviewer, providerId: ids.provider,
  });
  const contest = startInitialContest(database, ids.starter, `synthetic-cycle-start-${suffix}`);
  let cycleReceipt = null;
  if (cycleReceiptAmountCents > 0) {
    cycleReceipt = createFinancialReconciliation(database, {
      contestId: contest.id,
      providerId: ids.provider,
      amountCents: cycleReceiptAmountCents,
      externalReference: `synthetic-cycle-receipt-${suffix}`,
      idempotencyKey: `synthetic-cycle-receipt-key-${suffix}`,
      evidenceReference: `test-fixture://${suffix}/cycle-receipt.pdf`,
      evidenceSha256: 'd'.repeat(64),
      evidenceReason: 'Synthetic cycle receipt evidence for isolated testing.',
      submittedByUserId: ids.cycleReceiptSubmitter,
      requestId: `synthetic-cycle-receipt-submit-${suffix}`,
    });
    reviewFinancialReconciliation(database, {
      reconciliationId: cycleReceipt.id,
      evidenceId: cycleReceipt.evidenceId,
      decision: 'approved',
      reason: 'Independent synthetic cycle receipt review.',
      reviewerUserId: ids.cycleReceiptReviewer,
      requestId: `synthetic-cycle-receipt-review-${suffix}`,
    });
  }
  return { ...ids, contestId: contest.id, poolReceipt, cycleReceipt };
}

function addFundablePayouts(database, contestId, adminId, suffix) {
  const generatedAt = new Date().toISOString();
  const snapshotId = `synthetic-final-snapshot-${suffix}`;
  database.prepare(`
    UPDATE leaderboard_contests SET validated_video_ads = target_video_ads,
      phase = 'finalized', target_reached_at = ?, review_ends_at = ?, finalized_at = ?
    WHERE id = ?
  `).run(new Date(Date.now() - 90_000_000).toISOString(),
    new Date(Date.now() - 3_600_000).toISOString(), generatedAt, contestId);
  database.prepare(`
    INSERT INTO leaderboard_snapshots (
      id, contest_id, kind, revision, generated_at, generated_by_user_id, rules_version
    ) VALUES (?, ?, 'final', 1, ?, ?, 'leaderboard-v1')
  `).run(snapshotId, contestId, generatedAt, adminId);
  const insertSnapshotRow = database.prepare(`
    INSERT INTO leaderboard_snapshot_rows (
      snapshot_id, user_id, position, pseudonym_snapshot, validated_video_ads, prize_cents, tie_break_at
    ) VALUES (?, ?, ?, ?, 1, ?, ?)
  `);
  const insertPayout = database.prepare(`
    INSERT INTO contest_payouts (
      id, contest_id, user_id, final_snapshot_id, position, amount_cents,
      state, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'waiting_funds', ?, ?)
  `);
  for (let position = 1; position <= 100; position += 1) {
    const userId = `synthetic-reversal-winner-${suffix}-${String(position).padStart(3, '0')}`;
    insertMember(database, userId);
    insertSnapshotRow.run(snapshotId, userId, position, userId, getPrizeForRank(position), generatedAt);
    insertPayout.run(`synthetic-reversal-payout-${suffix}-${position}`, contestId,
      userId, snapshotId, position, getPrizeForRank(position), generatedAt, generatedAt);
  }
  return snapshotId;
}

function runConcurrentReversalWorker(databasePath, receiptId) {
  const dbModuleUrl = new URL('../db.mjs', import.meta.url).href;
  const serviceModuleUrl = new URL('../financial-service.mjs', import.meta.url).href;
  const script = `
    import { openDatabase, closeDatabase } from ${JSON.stringify(dbModuleUrl)};
    import { createFinancialReceiptReversal } from ${JSON.stringify(serviceModuleUrl)};
    const database = openDatabase(process.env.TAKECASH_TEST_DATABASE);
    try {
      const result = createFinancialReceiptReversal(database, {
        sourceKind: 'funding_pool',
        reconciliationId: process.env.TAKECASH_TEST_RECEIPT,
        reversalType: 'chargeback',
        amountCents: 7000,
        externalReference: 'synthetic-concurrent-chargeback',
        idempotencyKey: 'synthetic-concurrent-reversal-key',
        reason: 'Concurrent synthetic chargeback submission test.',
        submittedByUserId: 'concurrent-reversal-submitter',
        requestId: 'concurrent-reversal-test',
      });
      process.stdout.write(JSON.stringify({ id: result.id, created: result.created }));
    } catch (error) {
      process.stderr.write(error?.stack ?? String(error));
      process.exitCode = 1;
    } finally {
      closeDatabase(database);
    }
  `;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      cwd: process.cwd(),
      env: {
        PATH: process.env.PATH,
        TAKECASH_TEST_DATABASE: databasePath,
        TAKECASH_TEST_RECEIPT: receiptId,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0) {
        reject(new Error(`Synthetic reversal concurrency worker failed (${code}): ${stderr}`));
        return;
      }
      try { resolve(JSON.parse(stdout)); } catch (error) { reject(error); }
    });
  });
}

test('cycle receipt contra-entries are justified, idempotent, independently reviewed, and reflected in net funds', (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const fixture = setupCycleReceipt(database, 'cycle-review');
  const before = getVerifiedFundingSummary(database, fixture.contestId);
  assert.equal(before.collectedCents, CYCLE_BUDGET_CENTS + 60_000);

  const declaration = {
    sourceKind: 'cycle',
    reconciliationId: fixture.cycleReceipt.id,
    reversalType: 'refund',
    amountCents: 15_000,
    externalReference: 'synthetic-cycle-refund-1',
    idempotencyKey: 'synthetic-cycle-refund-key-1',
    reason: 'Synthetic partial refund recorded for audit testing.',
    submittedByUserId: fixture.reversalSubmitter,
    requestId: 'synthetic-cycle-refund-submit',
  };
  const pending = createFinancialReceiptReversal(database, declaration);
  assert.equal(pending.created, true);
  assert.equal(pending.state, 'pending_review');
  assert.equal(pending.availableCents, before.availableCents - 15_000);
  assert.equal(getVerifiedFundingSummary(database, fixture.contestId).pendingReversalCents, 15_000);

  const replay = createFinancialReceiptReversal(database, declaration);
  assert.equal(replay.created, false);
  assert.equal(replay.id, pending.id);
  assert.throws(() => createFinancialReceiptReversal(database, {
    ...declaration, amountCents: 50_000, idempotencyKey: 'synthetic-cycle-refund-key-over',
    externalReference: 'synthetic-cycle-refund-oversized',
  }), (error) => error.code === 'REVERSAL_EXCEEDS_SOURCE');
  assert.throws(() => createFinancialReceiptReversal(database, {
    ...declaration, idempotencyKey: '',
  }), (error) => error.code === 'INVALID_IDEMPOTENCY_KEY');
  assert.throws(() => createFinancialReceiptReversal(database, {
    ...declaration, reason: 'short', idempotencyKey: 'synthetic-cycle-refund-short-reason',
    externalReference: 'synthetic-cycle-refund-short-reason',
  }), (error) => error.code === 'INVALID_REASON');
  assert.throws(() => createFinancialReceiptReversal(database, {
    ...declaration, submittedByUserId: 'not-an-admin', idempotencyKey: 'synthetic-cycle-refund-not-admin',
    externalReference: 'synthetic-cycle-refund-not-admin',
  }), (error) => error.code === 'ADMIN_REQUIRED');

  assert.throws(() => reviewFinancialReceiptReversal(database, {
    reversalId: pending.id, decision: 'approved', reason: 'An independent review reason.',
    reviewerUserId: fixture.reversalSubmitter, requestId: 'synthetic-cycle-refund-self-review',
  }), (error) => error.code === 'INDEPENDENT_REVIEW_REQUIRED');
  const approved = reviewFinancialReceiptReversal(database, {
    reversalId: pending.id, decision: 'approved', reason: 'Independent synthetic approval of refund.',
    reviewerUserId: fixture.reversalReviewer, requestId: 'synthetic-cycle-refund-approve',
  });
  assert.equal(approved.created, true);
  assert.equal(approved.decision, 'approved');
  assert.equal(approved.manualInterventionRequired, false);
  assert.equal(approved.affectedCycles[0].collectedCents, CYCLE_BUDGET_CENTS + 45_000);
  assert.equal(approved.affectedCycles[0].availableCents, before.availableCents - 15_000);
  assert.equal(database.prepare('SELECT amount_cents AS amountCents FROM contest_financial_reconciliations WHERE id = ?').get(fixture.cycleReceipt.id).amountCents, 60_000);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM financial_receipt_reversals').get().count, 1);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM financial_receipt_reversal_reviews').get().count, 1);
  assert.equal(reviewFinancialReceiptReversal(database, {
    reversalId: pending.id, decision: 'approved', reason: 'Independent synthetic approval of refund.',
    reviewerUserId: fixture.reversalReviewer, requestId: 'synthetic-cycle-refund-approve-replay',
  }).created, false);
  assert.throws(() => reviewFinancialReceiptReversal(database, {
    reversalId: pending.id, decision: 'rejected', reason: 'Conflicting independent review.',
    reviewerUserId: fixture.reversalReviewer, requestId: 'synthetic-cycle-refund-conflict',
  }), (error) => error.code === 'REVERSAL_ALREADY_REVIEWED');

  const rejectedRequest = createFinancialReceiptReversal(database, {
    ...declaration,
    amountCents: 5_000,
    reversalType: 'chargeback',
    externalReference: 'synthetic-cycle-chargeback-rejected',
    idempotencyKey: 'synthetic-cycle-chargeback-rejected-key',
    reason: 'Synthetic disputed chargeback to be rejected.',
  });
  assert.equal(getVerifiedFundingSummary(database, fixture.contestId).availableCents, before.availableCents - 20_000);
  const rejected = reviewFinancialReceiptReversal(database, {
    reversalId: rejectedRequest.id, decision: 'rejected', reason: 'Synthetic evidence disproves this reversal.',
    reviewerUserId: fixture.reversalReviewer, requestId: 'synthetic-cycle-chargeback-reject',
  });
  assert.equal(rejected.decision, 'rejected');
  assert.equal(getVerifiedFundingSummary(database, fixture.contestId).availableCents, before.availableCents - 15_000);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_financial_reconciliations WHERE id = ?').get(fixture.cycleReceipt.id).count, 1);

  const overview = getAdminFinancialOverview(database);
  assert.equal(overview.receiptReversals.length, 2);
  assert.ok(overview.operations.some((operation) => operation.kind === 'financial_receipt_reversal' && operation.amountMinorUnits === -15_000));
  assert.ok(database.prepare("SELECT 1 FROM audit_log WHERE action = 'finance.receipt_reversal_approved' AND target_id = ?").get(pending.id));
});

test('approved pool contra-entry exposes reservation shortfalls without mutating existing reward allocations', (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const fixture = setupCycleReceipt(database, 'reserved-pool', { poolAmountCents: 600_000, cycleReceiptAmountCents: 0 });
  addFundablePayouts(database, fixture.contestId, fixture.starter, 'reserved-pool');
  const allocated = fundCycleRewards(database, {
    contestId: fixture.contestId,
    actorUserId: fixture.starter,
    reason: 'Allocate synthetic reserved rewards for reversal safety test.',
    requestId: 'synthetic-reversal-fund-payouts',
  });
  assert.equal(allocated.fundedCents, CYCLE_BUDGET_CENTS);
  const beforeAllocations = database.prepare(`
    SELECT COUNT(*) AS count, SUM(amount_cents) AS amountCents
    FROM contest_cycle_funding_payout_allocations
  `).get();
  assert.deepEqual(beforeAllocations, { count: 100, amountCents: CYCLE_BUDGET_CENTS });
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM contest_payouts WHERE state = 'validated'").get().count, 100);

  const declaration = createFinancialReceiptReversal(database, {
    sourceKind: 'funding_pool',
    reconciliationId: fixture.poolReceipt.id,
    reversalType: 'provider_reversal',
    amountCents: 300_000,
    externalReference: 'synthetic-pool-provider-reversal',
    idempotencyKey: 'synthetic-pool-provider-reversal-key',
    reason: 'Synthetic provider reversal affecting a reserved cycle budget.',
    submittedByUserId: fixture.reversalSubmitter,
    requestId: 'synthetic-pool-reversal-submit',
  });
  assert.equal(declaration.state, 'pending_review');
  assert.equal(getVerifiedFundingPoolSummary(database).pendingReservationExposureCents, 46_500);
  const approved = reviewFinancialReceiptReversal(database, {
    reversalId: declaration.id,
    decision: 'approved',
    reason: 'Independent synthetic approval; route to human finance follow-up.',
    reviewerUserId: fixture.reversalReviewer,
    requestId: 'synthetic-pool-reversal-approve',
  });
  assert.equal(approved.manualInterventionRequired, true);
  assert.match(approved.warning, /Aucune récompense existante n’a été retirée automatiquement/);
  assert.equal(approved.fundingPool.reservationShortfallCents, 46_500);
  assert.equal(approved.affectedCycles[0].reservationShortfallCents, 46_500);
  assert.equal(approved.affectedCycles[0].allocatedShortfallCents, 46_500);
  assert.equal(getVerifiedFundingPoolSummary(database).canStartCycle, false);
  assert.equal(database.prepare('SELECT amount_cents AS amountCents FROM contest_funding_pool_reconciliations WHERE id = ?').get(fixture.poolReceipt.id).amountCents, 600_000);

  const retryFunding = fundCycleRewards(database, {
    contestId: fixture.contestId,
    actorUserId: fixture.starter,
    reason: 'Retry must not modify previously reserved synthetic rewards.',
    requestId: 'synthetic-reversal-funding-retry',
  });
  assert.equal(retryFunding.created, false);
  assert.deepEqual(database.prepare(`
    SELECT COUNT(*) AS count, SUM(amount_cents) AS amountCents
    FROM contest_cycle_funding_payout_allocations
  `).get(), beforeAllocations);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM contest_payouts WHERE state = 'validated'").get().count, 100);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM contest_payouts WHERE state IN ('processing', 'paid')").get().count, 0);

  const overview = getAdminFinancialOverview(database);
  assert.ok(overview.alerts.some((alert) => alert.code === 'funding_pool_reservation_shortfall'));
  assert.ok(overview.alerts.some((alert) => alert.code === 'cycle_funding_reversal_shortfall'));
});

test('two concurrent requests with the same idempotency key produce only one pool reversal', async (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'takecash-reversal-concurrency-'));
  const databasePath = path.join(directory, 'synthetic.sqlite');
  let database = openDatabase(databasePath);
  try {
    for (const id of [
      'concurrent-reversal-submitter', 'concurrent-receipt-submitter',
      'concurrent-receipt-reviewer', 'concurrent-provider-approver',
    ]) insertAdmin(database, id);
    const receipt = createApprovedPoolReceipt(database, {
      suffix: 'concurrent', amountCents: 50_000,
      submitterId: 'concurrent-receipt-submitter', reviewerId: 'concurrent-receipt-reviewer',
      providerId: 'concurrent-provider',
    });
    closeDatabase(database);
    database = null;

    const results = await Promise.all([
      runConcurrentReversalWorker(databasePath, receipt.id),
      runConcurrentReversalWorker(databasePath, receipt.id),
    ]);
    assert.deepEqual(results.map((result) => result.created).sort(), [false, true]);
    assert.equal(results[0].id, results[1].id);
    database = openDatabase(databasePath);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM financial_receipt_reversals').get().count, 1);
    assert.equal(database.prepare('SELECT amount_cents AS amountCents FROM financial_receipt_reversals').get().amountCents, 7_000);
  } finally {
    if (database) closeDatabase(database);
    rmSync(directory, { recursive: true, force: true });
  }
});

test('HTTP reversal routes reject unauthenticated callers', async (t) => {
  const database = openDatabase(':memory:');
  const server = createApiServer({ database, env: { NODE_ENV: 'test' } });
  t.after(() => closeDatabase(database));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  server.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const route of ['/api/admin/financial/reversals', '/api/admin/financial/reversals/review']) {
    const response = await fetch(`${origin}${route}`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, 'admin_required');
  }
});
