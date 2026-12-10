import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { test } from 'node:test';
import { closeDatabase, openDatabase } from '../db.mjs';
import { createAuthenticatedSession } from '../auth.mjs';
import { appendAudit } from '../audit.mjs';
import { createApiServer } from '../http.mjs';
import { createFundingPoolReconciliation, reviewFundingPoolReconciliation } from '../financial-service.mjs';
import {
  approveContestFinalization,
  createDispute,
  finalizeExpiredContests,
  getAdminLeaderboardOverview,
  getPrizeForRank,
  resolveDispute,
  startInitialContest,
} from '../leaderboard-service.mjs';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REVIEW_WINDOW_MS = 24 * 60 * 60 * 1000;

function insertUser(database, id, role = 'member') {
  const timestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO users (
      id, email, pseudonym, password_salt, password_hash,
      password_n, password_r, password_p, role, state, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 32768, 8, 1, ?, 'active', ?, ?)
  `).run(id, `${id}@example.test`, id.slice(0, 40), Buffer.alloc(16, 61), Buffer.alloc(32, 62), role, timestamp, timestamp);
}

function enableMfa(database, userId, timestamp) {
  database.prepare(`
    INSERT INTO admin_mfa_credentials (
      user_id, secret_ciphertext, secret_iv, secret_tag, enabled_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(userId, Buffer.alloc(32, 63), Buffer.alloc(12, 64), Buffer.alloc(16, 65), timestamp, timestamp, timestamp);
}

function addApprovedPoolReceipt(database, prefix, submitterId) {
  const reviewerId = `${prefix}-pool-reviewer`;
  const providerId = `${prefix}-provider`;
  insertUser(database, reviewerId, 'admin');
  const timestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO advertising_providers (
      id, display_name, state, rewarded_traffic_authorized_at,
      cash_rewards_authorized_at, approved_by_user_id, approved_at, created_at
    ) VALUES (?, 'Synthetic fixture provider — not connected', 'approved', ?, ?, ?, ?, ?)
  `).run(providerId, timestamp, timestamp, reviewerId, timestamp, timestamp);
  const receipt = createFundingPoolReconciliation(database, {
    providerId,
    amountCents: 346_500,
    externalReference: `${prefix}-receipt-reference`,
    idempotencyKey: `${prefix}-receipt-key`,
    evidenceReference: `test-fixture://${prefix}/receipt`,
    evidenceSha256: 'a'.repeat(64),
    evidenceReason: 'Synthetic-only proof; no bank account or money movement.',
    submittedByUserId: submitterId,
    requestId: `${prefix}-receipt-submit`,
  });
  reviewFundingPoolReconciliation(database, {
    reconciliationId: receipt.id,
    evidenceId: receipt.evidenceId,
    decision: 'approved',
    reason: 'Synthetic independent pool review for an isolated test.',
    reviewerUserId: reviewerId,
    requestId: `${prefix}-receipt-review`,
  });
}

function createReviewableFixture(database, { prefix, adminIds = null } = {}) {
  const admins = adminIds ?? [`${prefix}-admin-a`, `${prefix}-admin-b`, `${prefix}-admin-c`];
  for (const id of admins) insertUser(database, id, 'admin');
  addApprovedPoolReceipt(database, prefix, admins[0]);
  const contest = startInitialContest(database, admins[0], `${prefix}-start`);
  const reviewEndsAt = new Date(Date.now() + 10 * 60 * 1000);
  const targetReachedAt = new Date(reviewEndsAt.getTime() - REVIEW_WINDOW_MS);
  database.prepare(`
    UPDATE leaderboard_contests
    SET validated_video_ads = 1500000, phase = 'provisional',
      target_reached_at = ?, review_ends_at = ?
    WHERE id = ?
  `).run(targetReachedAt.toISOString(), reviewEndsAt.toISOString(), contest.id);

  const insertParticipant = database.prepare(`
    INSERT INTO contest_participants (contest_id, user_id, validated_video_ads, last_counted_at)
    VALUES (?, ?, ?, ?)
  `);
  const snapshotId = `${prefix}-provisional-r1`;
  database.prepare(`
    INSERT INTO leaderboard_snapshots (
      id, contest_id, kind, revision, generated_at, generated_by_user_id, rules_version
    ) VALUES (?, ?, 'provisional', 1, ?, ?, 'leaderboard-v1')
  `).run(snapshotId, contest.id, targetReachedAt.toISOString(), admins[0]);
  const insertRow = database.prepare(`
    INSERT INTO leaderboard_snapshot_rows (
      snapshot_id, user_id, position, pseudonym_snapshot,
      validated_video_ads, prize_cents, tie_break_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const participantIds = [];
  for (let position = 1; position <= 100; position += 1) {
    const userId = `${prefix}-member-${String(position).padStart(3, '0')}`;
    const validatedVideos = 10_000 - position;
    insertUser(database, userId);
    participantIds.push(userId);
    insertParticipant.run(contest.id, userId, validatedVideos, targetReachedAt.toISOString());
    insertRow.run(
      snapshotId, userId, position, `Participant ${position}`,
      validatedVideos, getPrizeForRank(position), targetReachedAt.toISOString(),
    );
  }

  return {
    prefix, adminIds: admins, contestId: contest.id, snapshotId, participantIds,
    makeDue() {
      const now = Date.now();
      const dueAt = new Date(now - 1).toISOString();
      const targetAt = new Date(now - REVIEW_WINDOW_MS - 1).toISOString();
      database.prepare(`
        UPDATE leaderboard_contests SET target_reached_at = ?, review_ends_at = ? WHERE id = ?
      `).run(targetAt, dueAt, contest.id);
      return now;
    },
  };
}

function createAndResolveDispute(database, fixture, { participantIndex, resolverId, suffix }) {
  const dispute = createDispute(database, {
    userId: fixture.participantIds[participantIndex],
    contestId: fixture.contestId,
    category: 'classement',
    message: `Demande synthétique de revue ${suffix}.`,
    requestId: `${fixture.prefix}-${suffix}-open`,
    now: Date.now(),
  });
  resolveDispute(database, {
    disputeId: dispute.id,
    state: 'investigating',
    resolution: `Examen initial ${suffix}.`,
    actorUserId: resolverId,
    requestId: `${fixture.prefix}-${suffix}-investigating`,
  });
  resolveDispute(database, {
    disputeId: dispute.id,
    state: 'resolved',
    resolution: `Décision documentée ${suffix}.`,
    actorUserId: resolverId,
    requestId: `${fixture.prefix}-${suffix}-resolved`,
  });
  return dispute.id;
}

function approve(database, fixture, reviewerUserId, now, requestId = `${fixture.prefix}-approve`) {
  return approveContestFinalization(database, {
    contestId: fixture.contestId,
    reviewerUserId,
    reason: 'Revue indépendante du snapshot provisoire.',
    requestId,
    now,
  });
}

function openDatabaseAndFixture(databasePath, prefix) {
  mkdirSync(path.dirname(databasePath), { recursive: true });
  const database = openDatabase(databasePath);
  const fixture = createReviewableFixture(database, { prefix });
  const now = fixture.makeDue();
  closeDatabase(database);
  return { fixture, now };
}

const approvalWorkerSource = `
  import { parentPort, workerData } from 'node:worker_threads';
  (async () => {
    const [{ openDatabase, closeDatabase }, { approveContestFinalization }] = await Promise.all([
      import(workerData.databaseModule), import(workerData.leaderboardModule),
    ]);
    const database = openDatabase(workerData.databasePath);
    parentPort.postMessage({ type: 'ready' });
    Atomics.wait(new Int32Array(workerData.barrier), 0, 0);
    try {
      const result = approveContestFinalization(database, {
        contestId: workerData.contestId,
        reviewerUserId: workerData.reviewerUserId,
        reason: 'Concurrent synthetic finalization approval.',
        requestId: workerData.requestId,
        now: workerData.now,
      });
      parentPort.postMessage({ type: 'result', ok: true, reviewId: result.review.id });
    } catch (error) {
      parentPort.postMessage({ type: 'result', ok: false, code: error?.code ?? 'unknown_error' });
    } finally {
      closeDatabase(database);
    }
  })().catch((error) => parentPort.postMessage({ type: 'fatal', message: error?.message ?? String(error) }));
`;

function launchApprovalWorker(databasePath, fixture, reviewerUserId, now, requestId, barrier) {
  const worker = new Worker(approvalWorkerSource, {
    eval: true,
    type: 'module',
    workerData: {
      databasePath,
      contestId: fixture.contestId,
      reviewerUserId,
      now,
      requestId,
      barrier,
      databaseModule: new URL('../db.mjs', import.meta.url).href,
      leaderboardModule: new URL('../leaderboard-service.mjs', import.meta.url).href,
    },
  });
  let readyResolve;
  let readyReject;
  let resultResolve;
  let resultReject;
  const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  const result = new Promise((resolve, reject) => { resultResolve = resolve; resultReject = reject; });
  const exited = new Promise((resolve) => worker.once('exit', resolve));
  worker.ref();
  worker.on('message', (message) => {
    if (message?.type === 'ready') readyResolve();
    else if (message?.type === 'result') resultResolve(message);
    else if (message?.type === 'fatal') {
      const error = new Error(message.message);
      readyReject(error);
      resultReject(error);
    }
  });
  worker.once('error', (error) => {
    readyReject(error);
    resultReject(error);
  });
  worker.once('exit', (code) => {
    if (code !== 0) {
      const error = new Error(`approval worker exited before completing (code ${code})`);
      readyReject(error);
      resultReject(error);
    }
  });
  return { worker, ready, result, exited };
}

test('dispute handlers cannot approve, a different administrator can, and reviewer identity stays append-only', (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const fixture = createReviewableFixture(database, { prefix: 'independent-single-handler' });
  const [handlerId, independentReviewerId] = fixture.adminIds;
  const disputeId = createAndResolveDispute(database, fixture, {
    participantIndex: 0, resolverId: handlerId, suffix: 'single-dispute',
  });
  const now = fixture.makeDue();

  assert.equal(database.prepare(`
    SELECT actor_user_id AS actorUserId FROM audit_log
    WHERE target_kind = 'dispute' AND target_id = ? AND action = 'contest.dispute_resolved'
  `).get(disputeId).actorUserId, handlerId);
  assert.equal(database.prepare('SELECT assigned_to_user_id AS assignedTo FROM contest_disputes WHERE id = ?')
    .get(disputeId).assignedTo, handlerId);
  assert.equal(getAdminLeaderboardOverview(database, now, handlerId).canCurrentReviewerApproveFinalization, false);
  assert.equal(getAdminLeaderboardOverview(database, now, handlerId).finalizationReviewerConflict, true);
  assert.equal(getAdminLeaderboardOverview(database, now, independentReviewerId).canCurrentReviewerApproveFinalization, true);
  assert.throws(
    () => approve(database, fixture, handlerId, now, 'same-handler-approval'),
    (error) => error.code === 'FINALIZATION_REVIEWER_HANDLED_DISPUTE',
  );
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_finalization_reviews WHERE contest_id = ?')
    .get(fixture.contestId).count, 0, 'an incompatible approval writes no review row');

  const result = approve(database, fixture, independentReviewerId, now, 'different-admin-approval');
  const storedReview = database.prepare(`
    SELECT reviewer_user_id AS reviewerUserId, provisional_snapshot_id AS snapshotId
    FROM contest_finalization_reviews WHERE id = ?
  `).get(result.review.id);
  assert.equal(storedReview.reviewerUserId, independentReviewerId);
  assert.equal(storedReview.snapshotId, fixture.snapshotId);
  assert.equal(result.results[0].status, 'finalized');
  assert.throws(() => database.prepare(`
    UPDATE contest_finalization_reviews SET reason = 'Changed after approval' WHERE id = ?
  `).run(result.review.id), /append-only/);
  assert.throws(() => database.prepare('DELETE FROM contest_finalization_reviews WHERE id = ?').run(result.review.id), /append-only/);
  assert.throws(() => database.prepare('UPDATE audit_log SET reason = ? WHERE target_id = ?').run('rewritten', disputeId), /append-only/);
});

test('multiple disputes and multiple handlers require an administrator outside every recorded contest review', (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const fixture = createReviewableFixture(database, { prefix: 'independent-multiple-handlers' });
  const [firstHandler, secondHandler, independentReviewer] = fixture.adminIds;
  const firstDisputeId = createAndResolveDispute(database, fixture, {
    participantIndex: 0, resolverId: firstHandler, suffix: 'first-dispute',
  });
  const secondDisputeId = createAndResolveDispute(database, fixture, {
    participantIndex: 1, resolverId: secondHandler, suffix: 'second-dispute',
  });
  const now = fixture.makeDue();

  for (const handlerId of [firstHandler, secondHandler]) {
    assert.throws(
      () => approve(database, fixture, handlerId, now, `conflicted-${handlerId}`),
      (error) => error.code === 'FINALIZATION_REVIEWER_HANDLED_DISPUTE',
    );
  }
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_finalization_reviews WHERE contest_id = ?')
    .get(fixture.contestId).count, 0);
  assert.deepEqual(database.prepare(`
    SELECT target_id AS disputeId, actor_user_id AS actorUserId
    FROM audit_log
    WHERE target_kind = 'dispute' AND action = 'contest.dispute_resolved'
    ORDER BY target_id
  `).all().map((row) => row.disputeId).sort(), [firstDisputeId, secondDisputeId].sort());
  const accepted = approve(database, fixture, independentReviewer, now, 'independent-third-admin');
  assert.equal(database.prepare('SELECT reviewer_user_id FROM contest_finalization_reviews WHERE id = ?')
    .get(accepted.review.id).reviewer_user_id, independentReviewer);
});

test('an open dispute blocks approval; after resolution only a non-handler can approve', (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const fixture = createReviewableFixture(database, { prefix: 'independent-open-dispute' });
  const [handlerId, independentReviewerId] = fixture.adminIds;
  const dispute = createDispute(database, {
    userId: fixture.participantIds[0], contestId: fixture.contestId,
    category: 'classement', message: 'Demande synthétique encore ouverte.',
    requestId: 'independent-open-dispute-open', now: Date.now(),
  });
  const now = fixture.makeDue();
  assert.throws(
    () => approve(database, fixture, independentReviewerId, now, 'open-dispute-block'),
    (error) => error.code === 'FINALIZATION_HAS_OPEN_DISPUTES',
  );
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_finalization_reviews WHERE contest_id = ?')
    .get(fixture.contestId).count, 0);
  resolveDispute(database, {
    disputeId: dispute.id, state: 'resolved', resolution: 'Examen synthétique terminé.',
    actorUserId: handlerId, requestId: 'independent-open-dispute-resolve',
  });
  assert.throws(
    () => approve(database, fixture, handlerId, now, 'open-dispute-handler-recheck'),
    (error) => error.code === 'FINALIZATION_REVIEWER_HANDLED_DISPUTE',
  );
  const accepted = approve(database, fixture, independentReviewerId, now, 'open-dispute-independent-review');
  assert.equal(accepted.review.decision, 'approved');
});

test('a modified provisional snapshot requires approval of the new immutable revision, not an old approval', (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const fixture = createReviewableFixture(database, { prefix: 'independent-snapshot-revision' });
  const [oldReviewerId, currentReviewerId] = fixture.adminIds;
  const now = fixture.makeDue();
  const oldReviewId = 'synthetic-old-snapshot-approval';
  const timestamp = new Date(now - 10).toISOString();
  database.prepare(`
    INSERT INTO contest_finalization_reviews (
      id, contest_id, provisional_snapshot_id, reviewer_user_id, decision, reason, reviewed_at
    ) VALUES (?, ?, ?, ?, 'approved', ?, ?)
  `).run(oldReviewId, fixture.contestId, fixture.snapshotId, oldReviewerId,
    'Synthetic prior review of revision one only.', timestamp);
  appendAudit(database, {
    actorUserId: oldReviewerId, action: 'contest.human_finalization_approved',
    targetKind: 'contest_finalization_review', targetId: oldReviewId,
    reason: 'Synthetic approval record bound to revision one only.',
    requestId: 'synthetic-old-snapshot-approval-audit',
  });

  const revisionTwoId = `${fixture.prefix}-provisional-r2`;
  database.prepare(`
    INSERT INTO leaderboard_snapshots (
      id, contest_id, kind, revision, supersedes_snapshot_id,
      generated_at, generated_by_user_id, rules_version
    ) VALUES (?, ?, 'provisional', 2, ?, ?, ?, 'leaderboard-v1')
  `).run(revisionTwoId, fixture.contestId, fixture.snapshotId, timestamp, currentReviewerId);
  database.prepare(`
    INSERT INTO leaderboard_snapshot_rows (
      snapshot_id, user_id, position, pseudonym_snapshot,
      validated_video_ads, prize_cents, tie_break_at
    )
    SELECT ?, user_id, position,
      CASE WHEN position = 1 THEN 'Revised snapshot participant' ELSE pseudonym_snapshot END,
      validated_video_ads, prize_cents, tie_break_at
    FROM leaderboard_snapshot_rows WHERE snapshot_id = ?
  `).run(revisionTwoId, fixture.snapshotId);
  assert.throws(() => database.prepare(`
    UPDATE leaderboard_snapshot_rows SET pseudonym_snapshot = 'Mutated in place' WHERE snapshot_id = ? AND position = 1
  `).run(fixture.snapshotId), /append-only/);

  assert.deepEqual(finalizeExpiredContests(database, now), [
    { cycleNumber: 1, status: 'awaiting_human_approval', decision: null },
  ]);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM leaderboard_snapshots WHERE contest_id = ? AND kind = 'final'")
    .get(fixture.contestId).count, 0);
  const accepted = approve(database, fixture, currentReviewerId, now, 'approve-new-snapshot-revision');
  assert.equal(accepted.review.provisionalSnapshotId, revisionTwoId);
  assert.equal(accepted.results[0].status, 'finalized');
  const finalSnapshotId = database.prepare("SELECT id FROM leaderboard_snapshots WHERE contest_id = ? AND kind = 'final'")
    .get(fixture.contestId).id;
  const provisionalRows = database.prepare(`
    SELECT user_id, position, pseudonym_snapshot, validated_video_ads, prize_cents, tie_break_at
    FROM leaderboard_snapshot_rows WHERE snapshot_id = ? ORDER BY position
  `).all(revisionTwoId);
  const finalRows = database.prepare(`
    SELECT user_id, position, pseudonym_snapshot, validated_video_ads, prize_cents, tie_break_at
    FROM leaderboard_snapshot_rows WHERE snapshot_id = ? ORDER BY position
  `).all(finalSnapshotId);
  assert.deepEqual(finalRows, provisionalRows, 'final rows are copied from the exact revision that was approved');
  assert.equal(finalRows[0].pseudonym_snapshot, 'Revised snapshot participant');
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_finalization_reviews WHERE contest_id = ?')
    .get(fixture.contestId).count, 2, 'each immutable review remains bound to its own snapshot revision');
});

test('admin HTTP approval exposes the separation conflict and maps it to a refusal before finalization', async (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const fixture = createReviewableFixture(database, { prefix: 'independent-http-conflict' });
  const [handlerId, independentReviewerId] = fixture.adminIds;
  createAndResolveDispute(database, fixture, {
    participantIndex: 0, resolverId: handlerId, suffix: 'http-dispute',
  });
  const now = fixture.makeDue();
  const timestamp = new Date(now).toISOString();
  enableMfa(database, handlerId, timestamp);
  enableMfa(database, independentReviewerId, timestamp);
  const handlerSession = createAuthenticatedSession(database, {
    userId: handlerId, requestId: 'independent-http-handler-session', mfaVerified: true, now,
  });
  const independentSession = createAuthenticatedSession(database, {
    userId: independentReviewerId, requestId: 'independent-http-reviewer-session', mfaVerified: true, now,
  });
  const server = createApiServer({
    database,
    now: () => now,
    env: { NODE_ENV: 'test', TAKECASH_RATE_LIMIT_SECRET: 'synthetic-independent-review-http-secret' },
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    await server.securityEmailService.flush();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const base = `${origin}/api`;
  const handlerCookie = `takecash_session=${handlerSession.token}`;
  const reviewerCookie = `takecash_session=${independentSession.token}`;

  const overview = await fetch(`${base}/admin/overview`, { headers: { Cookie: handlerCookie } });
  assert.equal(overview.status, 200);
  const overviewPayload = await overview.json();
  assert.equal(overviewPayload.canCurrentReviewerApproveFinalization, false);
  assert.equal(overviewPayload.finalizationReviewerConflict, true);

  const conflicted = await fetch(`${base}/admin/contests/approve-finalization`, {
    method: 'POST',
    headers: { Origin: origin, Cookie: handlerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contestId: fixture.contestId, reason: 'Same dispute handler approval attempt.' }),
  });
  assert.equal(conflicted.status, 403);
  assert.equal((await conflicted.json()).error, 'finalization_reviewer_handled_dispute');
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_finalization_reviews WHERE contest_id = ?')
    .get(fixture.contestId).count, 0);

  const accepted = await fetch(`${base}/admin/contests/approve-finalization`, {
    method: 'POST',
    headers: { Origin: origin, Cookie: reviewerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contestId: fixture.contestId, reason: 'Independent reviewer approves snapshot.' }),
  });
  assert.equal(accepted.status, 200);
  const payload = await accepted.json();
  assert.equal(payload.review.provisionalSnapshotId, fixture.snapshotId);
  assert.equal(database.prepare('SELECT reviewer_user_id FROM contest_finalization_reviews WHERE id = ?')
    .get(payload.review.id).reviewer_user_id, independentReviewerId);
});

test('simultaneous approvals from independent administrators create one approval and one final result', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'takecash-parallel-approval-'));
  const databasePath = path.join(root, 'temporary.sqlite');
  const database = openDatabase(databasePath);
  const fixture = createReviewableFixture(database, { prefix: 'independent-concurrent-approval' });
  const now = fixture.makeDue();
  closeDatabase(database);
  const barrier = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT);
  const workers = [
    launchApprovalWorker(databasePath, fixture, fixture.adminIds[0], now, 'concurrent-review-one', barrier),
    launchApprovalWorker(databasePath, fixture, fixture.adminIds[1], now, 'concurrent-review-two', barrier),
  ];
  t.after(async () => {
    for (const { worker } of workers) {
      if (worker.threadId !== -1) await worker.terminate();
    }
    rmSync(root, { recursive: true, force: true });
  });

  await Promise.all(workers.map(({ ready }) => ready));
  const outcomesPromise = Promise.all(workers.map(({ result }) => result));
  Atomics.store(new Int32Array(barrier), 0, 1);
  Atomics.notify(new Int32Array(barrier), 0, workers.length);
  const outcomes = await outcomesPromise;
  const exitCodes = await Promise.all(workers.map(({ exited }) => exited));
  assert.deepEqual(exitCodes, [0, 0]);

  assert.equal(outcomes.filter((outcome) => outcome.ok).length, 1);
  assert.equal(outcomes.filter((outcome) => !outcome.ok).length, 1);
  assert.ok(outcomes.some((outcome) => outcome.code === 'FINALIZATION_ALREADY_APPROVED'
    || outcome.code === 'FINALIZATION_NOT_REVIEWABLE'));
  const verificationDatabase = openDatabase(databasePath);
  try {
    assert.equal(verificationDatabase.prepare('SELECT COUNT(*) AS count FROM contest_finalization_reviews WHERE contest_id = ?')
      .get(fixture.contestId).count, 1);
    assert.equal(verificationDatabase.prepare("SELECT phase FROM leaderboard_contests WHERE id = ?")
      .get(fixture.contestId).phase, 'finalized');
    assert.equal(verificationDatabase.prepare("SELECT COUNT(*) AS count FROM leaderboard_snapshots WHERE contest_id = ? AND kind = 'final'")
      .get(fixture.contestId).count, 1);
    assert.equal(verificationDatabase.prepare('SELECT COUNT(*) AS count FROM contest_payouts WHERE contest_id = ?')
      .get(fixture.contestId).count, 100);
  } finally {
    closeDatabase(verificationDatabase);
  }
});
