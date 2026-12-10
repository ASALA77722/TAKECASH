import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { closeDatabase, openDatabase } from '../db.mjs';
import {
  createFundingPoolReconciliation,
  fundCycleRewards,
  getVerifiedFundingPoolSummary,
  getVerifiedFundingSummary,
  recordProviderRevenueEntry,
  reviewFundingPoolReconciliation,
} from '../financial-service.mjs';
import {
  approveContestFinalization,
  getPrizeForRank,
  startInitialContest,
} from '../leaderboard-service.mjs';

const BUDGET_CENTS = 346_500;
const REVIEW_WINDOW_MS = 24 * 60 * 60 * 1000;

function insertAdmin(database, id) {
  const timestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO users (
      id, email, pseudonym, password_salt, password_hash,
      password_n, password_r, password_p, role, state, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 32768, 8, 1, 'admin', 'active', ?, ?)
  `).run(id, `${id}@example.test`, id, Buffer.alloc(16, 1), Buffer.alloc(32, 2), timestamp, timestamp);
}

function insertMember(database, id) {
  const timestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO users (
      id, email, pseudonym, password_salt, password_hash,
      password_n, password_r, password_p, role, state, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 32768, 8, 1, 'member', 'active', ?, ?)
  `).run(id, `${id}@example.test`, id, Buffer.alloc(16, 3), Buffer.alloc(32, 4), timestamp, timestamp);
}

function seedPoolReceipt(database, {
  amountCents = BUDGET_CENTS,
  suffix = 'default',
  reviewed = true,
} = {}) {
  const submitterUserId = `b2-submitter-${suffix}`;
  const reviewerUserId = `b2-reviewer-${suffix}`;
  const providerId = `b2-provider-${suffix}`;
  insertAdmin(database, submitterUserId);
  insertAdmin(database, reviewerUserId);
  const timestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO advertising_providers (
      id, display_name, state, rewarded_traffic_authorized_at,
      cash_rewards_authorized_at, approved_by_user_id, approved_at, created_at
    ) VALUES (?, 'B2 isolated fixture — not connected', 'approved', ?, ?, ?, ?, ?)
  `).run(providerId, timestamp, timestamp, reviewerUserId, timestamp, timestamp);

  const receipt = createFundingPoolReconciliation(database, {
    providerId,
    amountCents,
    externalReference: `b2-receipt-${suffix}`,
    idempotencyKey: `b2-pool-key-${suffix}`,
    evidenceReference: `test-fixture://${suffix}/remittance.pdf`,
    evidenceSha256: 'a'.repeat(64),
    evidenceReason: 'Isolated test fixture proof reference.',
    submittedByUserId: submitterUserId,
    requestId: `b2-submit-${suffix}`,
  });
  if (reviewed) {
    reviewFundingPoolReconciliation(database, {
      reconciliationId: receipt.id,
      evidenceId: receipt.evidenceId,
      decision: 'approved',
      reason: 'Independent isolated test review.',
      reviewerUserId,
      requestId: `b2-review-${suffix}`,
    });
  }
  return { ...receipt, providerId, submitterUserId, reviewerUserId };
}

function finalizeCycleDirectly(database, contestId, now = Date.now()) {
  const targetReachedAt = new Date(now - REVIEW_WINDOW_MS - 2_000).toISOString();
  const reviewEndsAt = new Date(now - 1_000).toISOString();
  const finalizedAt = new Date(now).toISOString();
  database.prepare(`
    UPDATE leaderboard_contests SET validated_video_ads = target_video_ads,
      phase = 'finalized', target_reached_at = ?, review_ends_at = ?, finalized_at = ?
    WHERE id = ?
  `).run(targetReachedAt, reviewEndsAt, finalizedAt, contestId);
}

function buildFinalizableCycle(database, { prefix, now = Date.now() }) {
  const adminId = `b2-finalizer-${prefix}`;
  insertAdmin(database, adminId);
  seedPoolReceipt(database, { suffix: `${prefix}-initial` });
  const contest = startInitialContest(database, adminId, `b2-start-${prefix}`);

  const targetReachedAt = new Date(now - REVIEW_WINDOW_MS - 2_000).toISOString();
  const reviewEndsAt = new Date(now - 1_000).toISOString();
  database.prepare(`
    UPDATE leaderboard_contests SET validated_video_ads = target_video_ads,
      phase = 'provisional', target_reached_at = ?, review_ends_at = ?
    WHERE id = ?
  `).run(targetReachedAt, reviewEndsAt, contest.id);

  const snapshotId = `b2-provisional-${prefix}`;
  database.prepare(`
    INSERT INTO leaderboard_snapshots (
      id, contest_id, kind, revision, generated_at, generated_by_user_id, rules_version
    ) VALUES (?, ?, 'provisional', 1, ?, ?, 'leaderboard-v1')
  `).run(snapshotId, contest.id, targetReachedAt, adminId);
  const insertParticipant = database.prepare(`
    INSERT INTO contest_participants (contest_id, user_id, validated_video_ads, last_counted_at)
    VALUES (?, ?, 1, ?)
  `);
  const insertSnapshotRow = database.prepare(`
    INSERT INTO leaderboard_snapshot_rows (
      snapshot_id, user_id, position, pseudonym_snapshot,
      validated_video_ads, prize_cents, tie_break_at
    ) VALUES (?, ?, ?, ?, 1, ?, ?)
  `);
  for (let position = 1; position <= 100; position += 1) {
    const userId = `b2-winner-${prefix}-${String(position).padStart(3, '0')}`;
    insertMember(database, userId);
    insertParticipant.run(contest.id, userId, targetReachedAt);
    insertSnapshotRow.run(snapshotId, userId, position, userId, getPrizeForRank(position), targetReachedAt);
  }
  return { adminId, contestId: contest.id, now };
}

function approveFinalizableCycle(database, fixture) {
  return approveContestFinalization(database, {
    contestId: fixture.contestId,
    reviewerUserId: fixture.adminId,
    reason: 'Independent isolated review of the completed ranking.',
    requestId: `b2-finalize-${fixture.contestId}`,
    now: fixture.now,
  });
}

function runCompetingStart(databasePath, requestId) {
  const dbModuleUrl = new URL('../db.mjs', import.meta.url).href;
  const serviceModuleUrl = new URL('../leaderboard-service.mjs', import.meta.url).href;
  const script = `
    import { openDatabase, closeDatabase } from ${JSON.stringify(dbModuleUrl)};
    import { startInitialContest } from ${JSON.stringify(serviceModuleUrl)};
    const database = openDatabase(process.env.B2_DATABASE_PATH);
    try {
      const contest = startInitialContest(database, 'b2-concurrent-admin', process.env.B2_REQUEST_ID);
      process.stdout.write(JSON.stringify({ ok: true, contestId: contest.id }));
    } catch (error) {
      if (error?.code === 'CONTEST_EXISTS') {
        process.stdout.write(JSON.stringify({ ok: false, code: error.code }));
      } else {
        process.stderr.write(error?.stack ?? String(error));
        process.exitCode = 1;
      }
    } finally {
      closeDatabase(database);
    }
  `;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      cwd: process.cwd(),
      env: { ...process.env, B2_DATABASE_PATH: databasePath, B2_REQUEST_ID: requestId },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0) {
        reject(new Error(`Concurrent start worker failed (${code}): ${stderr || stdout}`));
        return;
      }
      try { resolve(JSON.parse(stdout)); } catch (error) { reject(error); }
    });
  });
}

test('cycle opening accepts exactly 346,500 approved, evidenced and independent EUR cents and reserves them atomically', (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const adminId = 'b2-exact-start-admin';
  insertAdmin(database, adminId);
  seedPoolReceipt(database, { amountCents: BUDGET_CENTS, suffix: 'exact' });

  const contest = startInitialContest(database, adminId, 'b2-exact-start');
  assert.equal(contest.cycleNumber, 1);
  assert.equal(contest.phase, 'active');
  assert.deepEqual(database.prepare(`
    SELECT SUM(amount_cents) AS cents, COUNT(*) AS count
    FROM contest_cycle_funding_reservations WHERE contest_id = ?
  `).get(contest.id), { cents: BUDGET_CENTS, count: 1 });
  assert.deepEqual(getVerifiedFundingPoolSummary(database), {
    requiredCents: BUDGET_CENTS, grossCollectedCents: BUDGET_CENTS,
    reversedCents: 0, collectedCents: BUDGET_CENTS,
    reservedCents: BUDGET_CENTS, pendingReversalCents: 0,
    availableCents: 0, reservationShortfallCents: 0,
    pendingReservationExposureCents: 0, reconciliationCount: 1, canStartCycle: false,
  });
  assert.deepEqual(getVerifiedFundingSummary(database, contest.id), {
    requiredCents: BUDGET_CENTS, collectedCents: BUDGET_CENTS,
    allocatedCents: 0, availableCents: BUDGET_CENTS,
    reservedCents: BUDGET_CENTS, pendingReversalCents: 0,
    reservationShortfallCents: 0, allocatedShortfallCents: 0,
    reconciliationCount: 1,
  });
  assert.ok(database.prepare("SELECT 1 FROM audit_log WHERE action = 'finance.cycle_funding_reserved' AND target_id = ?").get(contest.id));
});

test('346,499 cents and zero available cents refuse manual creation without leaving a cycle or reservation', (t) => {
  for (const amountCents of [346_499, 0]) {
    const database = openDatabase(':memory:');
    try {
      const adminId = `b2-short-admin-${amountCents}`;
      insertAdmin(database, adminId);
      if (amountCents > 0) seedPoolReceipt(database, { amountCents, suffix: `short-${amountCents}` });
      assert.throws(
        () => startInitialContest(database, adminId, `b2-short-start-${amountCents}`),
        (error) => error.code === 'INSUFFICIENT_VERIFIED_FUNDS'
          && error.availableCents === amountCents && error.requiredCents === BUDGET_CENTS,
      );
      assert.equal(database.prepare('SELECT COUNT(*) AS count FROM leaderboard_contests').get().count, 0);
      assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_cycle_funding_reservations').get().count, 0);
      assert.ok(database.prepare("SELECT 1 FROM audit_log WHERE action = 'contest.initial_cycle_start_blocked_funding'").get());
    } finally {
      closeDatabase(database);
    }
  }
});

test('pending evidence and an attempted self-review never make a pool receipt available', (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const adminId = 'b2-pending-start-admin';
  insertAdmin(database, adminId);
  const receipt = seedPoolReceipt(database, { amountCents: BUDGET_CENTS, suffix: 'pending', reviewed: false });
  assert.throws(() => reviewFundingPoolReconciliation(database, {
    reconciliationId: receipt.id,
    evidenceId: receipt.evidenceId,
    decision: 'approved',
    reason: 'Self approval must be rejected.',
    reviewerUserId: receipt.submitterUserId,
    requestId: 'b2-self-review',
  }), (error) => error.code === 'INDEPENDENT_REVIEW_REQUIRED');
  assert.equal(getVerifiedFundingPoolSummary(database).availableCents, 0);
  assert.throws(() => startInitialContest(database, adminId, 'b2-pending-start'), (error) => error.code === 'INSUFFICIENT_VERIFIED_FUNDS');
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM leaderboard_contests').get().count, 0);
  assert.throws(() => createFundingPoolReconciliation(database, {
    providerId: receipt.providerId, amountCents: BUDGET_CENTS,
    externalReference: 'b2-invalid-proof', idempotencyKey: 'b2-invalid-proof-key',
    evidenceReference: 'test-fixture://missing-hash', evidenceSha256: '',
    evidenceReason: 'Missing proof hash should fail.', submittedByUserId: receipt.submitterUserId,
    requestId: 'b2-invalid-proof',
  }), (error) => error.code === 'MISSING_FINANCIAL_EVIDENCE');
});

test('estimated and confirmed-but-not-collected ad revenue cannot replace a pool receipt', (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const adminId = 'b2-uncollected-admin';
  const memberId = 'b2-uncollected-member';
  insertAdmin(database, adminId);
  insertMember(database, memberId);
  const receipt = seedPoolReceipt(database, { suffix: 'uncollected' });
  const contest = startInitialContest(database, adminId, 'b2-uncollected-cycle-one');
  const timestamp = new Date().toISOString();
  const eventId = 'b2-uncollected-event';
  const conversionId = 'b2-uncollected-conversion';
  const attemptId = 'b2-uncollected-attempt';
  database.transaction(() => {
    database.prepare(`
      INSERT INTO provider_conversion_claims (provider_id, external_conversion_id, source_event_id, claimed_at)
      VALUES (?, ?, ?, ?)
    `).run(receipt.providerId, conversionId, eventId, timestamp);
    database.prepare(`
      INSERT INTO contest_ad_events (
        id, contest_id, provider_id, external_event_id, external_conversion_id, user_id,
        kind, state, completed_at, provider_confirmed_at, signature_verified_at,
        payload_sha256, accepted_at, received_at
      ) VALUES (?, ?, ?, 'b2-uncollected-external-event', ?, ?, 'video_ad', 'accepted', ?, ?, ?, ?, ?, ?)
    `).run(eventId, contest.id, receipt.providerId, conversionId, memberId,
      timestamp, timestamp, timestamp, 'b'.repeat(64), timestamp, timestamp);
    database.prepare(`
      INSERT INTO video_ad_attempts (
        id, contest_id, provider_id, user_id, external_attempt_id, state,
        started_at, completed_at, validated_at, counted_event_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'b2-uncollected-external-attempt', 'validated', ?, ?, ?, ?, ?, ?)
    `).run(attemptId, contest.id, receipt.providerId, memberId,
      timestamp, timestamp, timestamp, eventId, timestamp, timestamp);
  }).immediate();
  recordProviderRevenueEntry(database, {
    attemptId, providerId: receipt.providerId, stage: 'estimated', amountMinorUnits: BUDGET_CENTS,
    currencyCode: 'EUR', externalReference: 'b2-estimated-only', idempotencyKey: 'b2-estimated-key',
    requestId: 'b2-estimated-entry',
  });
  recordProviderRevenueEntry(database, {
    attemptId, providerId: receipt.providerId, stage: 'confirmed', amountMinorUnits: BUDGET_CENTS,
    currencyCode: 'EUR', externalReference: 'b2-confirmed-not-collected', idempotencyKey: 'b2-confirmed-key',
    requestId: 'b2-confirmed-entry',
  });

  finalizeCycleDirectly(database, contest.id);
  assert.equal(getVerifiedFundingPoolSummary(database).availableCents, 0);
  assert.throws(() => startInitialContest(database, adminId, 'b2-uncollected-cycle-two'), (error) => error.code === 'INSUFFICIENT_VERIFIED_FUNDS');
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM leaderboard_contests').get().count, 1);
});

test('existing reservations reduce the available balance and manual retry preserves the finalized cycle', (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const adminId = 'b2-reservation-admin';
  insertAdmin(database, adminId);
  seedPoolReceipt(database, { amountCents: 600_000, suffix: 'partial-after-reservation' });
  const first = startInitialContest(database, adminId, 'b2-reservation-cycle-one');
  finalizeCycleDirectly(database, first.id);

  assert.equal(getVerifiedFundingPoolSummary(database).availableCents, 253_500);
  assert.throws(
    () => startInitialContest(database, adminId, 'b2-reservation-cycle-two'),
    (error) => error.code === 'INSUFFICIENT_VERIFIED_FUNDS' && error.availableCents === 253_500,
  );
  assert.equal(database.prepare('SELECT phase FROM leaderboard_contests WHERE id = ?').get(first.id).phase, 'finalized');
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM leaderboard_contests').get().count, 1);
  assert.equal(database.prepare('SELECT SUM(amount_cents) AS cents FROM contest_cycle_funding_reservations').get().cents, BUDGET_CENTS);
});

test('automatic renewal without fresh verified funds finalizes the prior cycle, blocks the next cycle, and preserves only earned rewards', (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const fixture = buildFinalizableCycle(database, { prefix: 'renewal-blocked' });
  const finalized = approveFinalizableCycle(database, fixture);
  assert.equal(finalized.results[0].cycleNumber, 1);
  assert.equal(finalized.results[0].status, 'finalized');
  assert.equal(finalized.results[0].renewalStatus, 'blocked_insufficient_funds');
  assert.equal(finalized.results[0].requiredCents, BUDGET_CENTS);
  assert.equal(finalized.results[0].availableCents, 0);
  assert.match(finalized.results[0].message, /346500 centimes.*0 centimes sont disponibles/);
  assert.equal(database.prepare('SELECT phase FROM leaderboard_contests WHERE id = ?').get(fixture.contestId).phase, 'finalized');
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM leaderboard_contests').get().count, 1);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_payouts WHERE contest_id = ?').get(fixture.contestId).count, 100);
  assert.equal(database.prepare('SELECT SUM(amount_cents) AS cents FROM contest_payouts WHERE contest_id = ?').get(fixture.contestId).cents, BUDGET_CENTS);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM contest_payouts WHERE state IN ('processing', 'paid')").get().count, 0);
  assert.ok(database.prepare("SELECT 1 FROM audit_log WHERE action = 'contest.next_cycle_start_blocked_funding' AND target_id = ?").get(fixture.contestId));
  assert.equal(database.prepare('SELECT SUM(amount_cents) AS cents FROM contest_cycle_funding_reservations WHERE contest_id = ?').get(fixture.contestId).cents, BUDGET_CENTS);

  const funded = fundCycleRewards(database, {
    contestId: fixture.contestId, actorUserId: fixture.adminId,
    reason: 'Allocate only the completed cycle reserved budget.',
    requestId: 'b2-fund-earned-cycle', now: fixture.now,
  });
  assert.equal(funded.fundedCents, BUDGET_CENTS);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM contest_payouts WHERE state = 'validated'").get().count, 100);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM contest_payouts WHERE state IN ('processing', 'paid')").get().count, 0);
});

test('automatic renewal opens the next cycle only after reserving a second complete approved budget', (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const fixture = buildFinalizableCycle(database, { prefix: 'renewal-funded' });
  seedPoolReceipt(database, { suffix: 'renewal-funded-next-cycle' });
  const finalized = approveFinalizableCycle(database, fixture);

  assert.deepEqual(finalized.results, [{ cycleNumber: 1, status: 'finalized', nextCycle: 2 }]);
  const active = database.prepare("SELECT id, cycle_number AS cycleNumber FROM leaderboard_contests WHERE phase = 'active'").get();
  assert.ok(active);
  assert.equal(active.cycleNumber, 2);
  assert.equal(database.prepare('SELECT SUM(amount_cents) AS cents FROM contest_cycle_funding_reservations WHERE contest_id = ?').get(active.id).cents, BUDGET_CENTS);
  assert.equal(getVerifiedFundingPoolSummary(database).availableCents, 0);
});

test('configured API startup refuses an unfunded automatic first cycle but keeps the API running', async (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'takecash-b2-autostart-'));
  const databasePath = path.join(directory, 'isolated.sqlite');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const child = spawn(process.execPath, ['server/api.mjs'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      TAKECASH_DATABASE_PATH: databasePath,
      TAKECASH_AUTO_START_FIRST_CYCLE: 'true',
      TAKECASH_API_HOST: '127.0.0.1',
      TAKECASH_API_PORT: '0',
      TAKECASH_FINALIZE_INTERVAL_MS: '10000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await once(child, 'exit');
    }
  });
  let startupTimeout;
  try {
    await Promise.race([
      new Promise((resolve, reject) => {
        const check = () => {
          if (stdout.includes('TAKECASH API listening') && stderr.includes('Automatic initial cycle start refused')) resolve();
          else if (child.exitCode !== null || child.signalCode !== null) reject(new Error(`API exited early: ${stdout}\\n${stderr}`));
        };
        child.stdout.on('data', check);
        child.stderr.on('data', check);
        child.once('exit', check);
        check();
      }),
      new Promise((_, reject) => {
        startupTimeout = setTimeout(() => reject(new Error(`API startup timed out: ${stdout}\\n${stderr}`)), 10_000);
      }),
    ]);
  } finally {
    clearTimeout(startupTimeout);
  }
  assert.match(stderr, /Automatic initial cycle start refused/);
  assert.match(stderr, /346500 centimes/);
  child.kill('SIGTERM');
  await once(child, 'exit');

  const database = openDatabase(databasePath);
  try {
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM leaderboard_contests').get().count, 0);
    assert.ok(database.prepare("SELECT 1 FROM audit_log WHERE action = 'contest.initial_cycle_start_blocked_funding'").get());
  } finally {
    closeDatabase(database);
  }
});

test('two independent server processes starting simultaneously cannot double-open or double-reserve the budget', async (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'takecash-b2-concurrency-'));
  const databasePath = path.join(directory, 'isolated.sqlite');
  t.after(() => rmSync(directory, { recursive: true, force: true }));

  const setup = openDatabase(databasePath);
  insertAdmin(setup, 'b2-concurrent-admin');
  seedPoolReceipt(setup, { suffix: 'concurrent', amountCents: BUDGET_CENTS });
  closeDatabase(setup);

  const results = await Promise.all([
    runCompetingStart(databasePath, 'b2-concurrent-start-a'),
    runCompetingStart(databasePath, 'b2-concurrent-start-b'),
  ]);
  assert.equal(results.filter((result) => result.ok).length, 1);
  assert.equal(results.filter((result) => result.code === 'CONTEST_EXISTS').length, 1);

  const database = openDatabase(databasePath);
  try {
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM leaderboard_contests').get().count, 1);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_cycle_funding_reservations').get().count, 1);
    assert.equal(database.prepare('SELECT SUM(amount_cents) AS cents FROM contest_cycle_funding_reservations').get().cents, BUDGET_CENTS);
    assert.equal(getVerifiedFundingPoolSummary(database).availableCents, 0);
  } finally {
    closeDatabase(database);
  }
});
