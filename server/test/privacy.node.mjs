import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closeDatabase, openDatabase } from '../db.mjs';
import { createAuthenticatedSession } from '../auth.mjs';
import { createApiServer } from '../http.mjs';
import {
  createAccountDeletionRequest,
  completeAccountDeletionRequest,
  exportOwnAccountData,
  getAdminDeletionRequests,
  getOwnDeletionRequests,
  reviewAccountDeletionRequest,
  withdrawAccountDeletionRequest,
} from '../privacy-service.mjs';
import {
  createFundingPoolReconciliation,
  reviewFundingPoolReconciliation,
} from '../financial-service.mjs';
import { getPublicLeaderboard, startInitialContest } from '../leaderboard-service.mjs';

const CYCLE_BUDGET_CENTS = 346_500;

function insertAdmin(database, id) {
  const timestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO users (
      id, email, pseudonym, password_salt, password_hash,
      password_n, password_r, password_p, role, state, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 32768, 8, 1, 'admin', 'active', ?, ?)
  `).run(id, `${id}@example.test`, id.slice(0, 40), Buffer.alloc(16, 21), Buffer.alloc(32, 22), timestamp, timestamp);
}

function insertMember(database, id) {
  const timestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO users (
      id, email, pseudonym, password_salt, password_hash,
      password_n, password_r, password_p, role, state, created_at, updated_at,
      email_verified_at, email_verification_required
    ) VALUES (?, ?, ?, ?, ?, 32768, 8, 1, 'member', 'active', ?, ?, ?, 0)
  `).run(id, `${id}@example.test`, id.slice(0, 40), Buffer.alloc(16, 23), Buffer.alloc(32, 24), timestamp, timestamp, timestamp);
}

function createAdminSession(database, id, requestId) {
  insertAdmin(database, id);
  const timestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO admin_mfa_credentials (
      user_id, secret_ciphertext, secret_iv, secret_tag, enabled_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, Buffer.alloc(32, 31), Buffer.alloc(12, 32), Buffer.alloc(16, 33), timestamp, timestamp, timestamp);
  return createAuthenticatedSession(database, {
    userId: id, requestId, mfaVerified: true,
  });
}

function seedPrivacyFixture(database, suffix = 'rights') {
  const ids = {
    poolSubmitter: `rights-pool-submitter-${suffix}`,
    poolReviewer: `rights-pool-reviewer-${suffix}`,
    starter: `rights-cycle-starter-${suffix}`,
    privacyReviewer: `rights-privacy-reviewer-${suffix}`,
    privacyCloser: `rights-privacy-closer-${suffix}`,
    member: `rights-member-${suffix}`,
    otherMember: `rights-other-member-${suffix}`,
    provider: `rights-provider-${suffix}`,
  };
  for (const id of [ids.poolSubmitter, ids.poolReviewer, ids.starter, ids.privacyReviewer, ids.privacyCloser]) insertAdmin(database, id);
  insertMember(database, ids.member);
  insertMember(database, ids.otherMember);

  const timestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO advertising_providers (
      id, display_name, state, rewarded_traffic_authorized_at,
      cash_rewards_authorized_at, approved_by_user_id, approved_at, created_at
    ) VALUES (?, 'Synthetic privacy test provider — offline only', 'approved', ?, ?, ?, ?, ?)
  `).run(ids.provider, timestamp, timestamp, ids.poolReviewer, timestamp, timestamp);
  const poolReceipt = createFundingPoolReconciliation(database, {
    providerId: ids.provider,
    amountCents: 800_000,
    externalReference: `rights-pool-receipt-${suffix}`,
    idempotencyKey: `rights-pool-key-${suffix}`,
    evidenceReference: `test-fixture://${suffix}/pool.pdf`,
    evidenceSha256: 'f'.repeat(64),
    evidenceReason: 'Synthetic proof reference; no real account or movement.',
    submittedByUserId: ids.poolSubmitter,
    requestId: `rights-pool-submit-${suffix}`,
  });
  reviewFundingPoolReconciliation(database, {
    reconciliationId: poolReceipt.id,
    evidenceId: poolReceipt.evidenceId,
    decision: 'approved',
    reason: 'Independent synthetic funding review.',
    reviewerUserId: ids.poolReviewer,
    requestId: `rights-pool-review-${suffix}`,
  });

  const firstCycle = startInitialContest(database, ids.starter, `rights-first-cycle-${suffix}`);
  database.prepare(`
    INSERT INTO contest_participants (contest_id, user_id, validated_video_ads, last_counted_at)
    VALUES (?, ?, 30, ?), (?, ?, 20, ?)
  `).run(firstCycle.id, ids.member, timestamp, firstCycle.id, ids.otherMember, timestamp);
  const firstTargetReachedAt = new Date(Date.now() - 90_000_000).toISOString();
  const firstReviewEndsAt = new Date(Date.now() - 3_600_000).toISOString();
  const finalizedAt = new Date().toISOString();
  database.prepare(`
    UPDATE leaderboard_contests SET validated_video_ads = target_video_ads,
      phase = 'finalized', target_reached_at = ?, review_ends_at = ?, finalized_at = ?
    WHERE id = ?
  `).run(firstTargetReachedAt, firstReviewEndsAt, finalizedAt, firstCycle.id);
  const snapshotId = `rights-final-snapshot-${suffix}`;
  database.prepare(`
    INSERT INTO leaderboard_snapshots (
      id, contest_id, kind, revision, generated_at, generated_by_user_id, rules_version
    ) VALUES (?, ?, 'final', 1, ?, ?, 'leaderboard-v1')
  `).run(snapshotId, firstCycle.id, finalizedAt, ids.starter);
  const insertSnapshotRow = database.prepare(`
    INSERT INTO leaderboard_snapshot_rows (
      snapshot_id, user_id, position, pseudonym_snapshot,
      validated_video_ads, prize_cents, tie_break_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertSnapshotRow.run(snapshotId, ids.member, 1, 'Public-Pseudonym', 30, 105_000, firstTargetReachedAt);
  insertSnapshotRow.run(snapshotId, ids.otherMember, 2, 'Other-Pseudonym', 20, 52_500, firstTargetReachedAt);
  const payoutId = `rights-waiting-payout-${suffix}`;
  database.prepare(`
    INSERT INTO contest_payouts (
      id, contest_id, user_id, final_snapshot_id, position, amount_cents,
      state, reason, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 1, 105000, 'waiting_funds', 'Synthetic pending award; no payment.', ?, ?)
  `).run(payoutId, firstCycle.id, ids.member, snapshotId, timestamp, timestamp);
  database.prepare(`
    INSERT INTO contest_payout_history (
      id, payout_id, contest_id, actor_user_id, from_state, to_state,
      amount_cents, provider_reference, reason, occurred_at
    ) VALUES (?, ?, ?, ?, 'pending_verification', 'waiting_funds', 105000, NULL, ?, ?)
  `).run(`rights-payout-history-${suffix}`, payoutId, firstCycle.id, ids.starter,
    'Synthetic history fixture; no payment is sent.', timestamp);
  database.prepare(`
    INSERT INTO contest_disputes (
      id, public_reference, contest_id, user_id, category, message, state, created_at
    ) VALUES (?, ?, ?, ?, 'ranking', 'Synthetic unresolved ranking appeal.', 'open', ?)
  `).run(`rights-dispute-${suffix}`, `TC-PRIVACY-${suffix}`, firstCycle.id, ids.member, timestamp);

  const currentCycle = startInitialContest(database, ids.starter, `rights-second-cycle-${suffix}`);
  database.prepare(`
    INSERT INTO contest_participants (contest_id, user_id, validated_video_ads, last_counted_at)
    VALUES (?, ?, 7, ?), (?, ?, 5, ?)
  `).run(currentCycle.id, ids.member, timestamp, currentCycle.id, ids.otherMember, timestamp);
  const attemptId = `rights-attempt-${suffix}`;
  database.prepare(`
    INSERT INTO video_ad_attempts (
      id, contest_id, provider_id, user_id, external_attempt_id, state,
      started_at, completed_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?)
  `).run(attemptId, currentCycle.id, ids.provider, ids.member, `rights-external-attempt-${suffix}`,
    timestamp, timestamp, timestamp, timestamp);
  database.prepare(`
    INSERT INTO video_ad_revenue_entries (
      id, attempt_id, provider_id, stage, entry_type, amount_minor_units,
      currency_code, source_entry_id, reason, recorded_by_user_id, recorded_at,
      effective_at, idempotency_key, external_reference
    ) VALUES (?, ?, ?, 'estimated', 'original', 1234, 'EUR', NULL, NULL, NULL, ?, NULL, ?, ?)
  `).run(`rights-revenue-${suffix}`, attemptId, ids.provider, timestamp,
    `rights-revenue-key-${suffix}`, `rights-revenue-reference-${suffix}`);
  return { ...ids, firstCycleId: firstCycle.id, currentCycleId: currentCycle.id, payoutId, attemptId };
}

test('member export contains only the authenticated member’s selected data and excludes credentials and other users', (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const fixture = seedPrivacyFixture(database, 'export');
  const session = createAuthenticatedSession(database, {
    userId: fixture.member, requestId: 'privacy-export-session',
  });
  const exported = exportOwnAccountData(database, fixture.member);
  const serialized = JSON.stringify(exported);
  assert.equal(exported.account.id, fixture.member);
  assert.equal(exported.account.email, `${fixture.member}@example.test`);
  assert.equal(exported.contestParticipation.length, 2);
  assert.equal(exported.videoAttempts.length, 1);
  assert.equal(exported.videoAttempts[0].id, fixture.attemptId);
  assert.equal(exported.videoRevenueEntries.length, 1);
  assert.equal(exported.contestDisputes.length, 1);
  assert.equal(exported.rewards.length, 1);
  assert.ok(!serialized.includes(fixture.otherMember));
  assert.ok(!serialized.includes(`${fixture.otherMember}@example.test`));
  assert.ok(!serialized.includes(session.token));
  assert.ok(!serialized.includes('password_hash'));
  assert.ok(!serialized.includes('token_hash'));
});

test('member deletion workflow is authenticated, reviewable, withdrawable, and closes only after explicit retained-record acknowledgement', (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const fixture = seedPrivacyFixture(database, 'deletion');
  const session = createAuthenticatedSession(database, {
    userId: fixture.member, requestId: 'privacy-delete-session',
  });
  const beforePublic = getPublicLeaderboard(database);
  const currentBefore = beforePublic.rows.map(({ position, pseudonym, validatedAds, rewardCents }) => ({
    position, pseudonym, validatedAds, rewardCents,
  }));
  assert.equal(currentBefore[0].pseudonym, 'rights-member-deletion'.slice(0, 40));

  const request = createAccountDeletionRequest(database, {
    userId: fixture.member, requestId: 'privacy-delete-request',
  });
  assert.equal(request.created, true);
  assert.equal(request.status, 'pending');
  assert.equal(createAccountDeletionRequest(database, {
    userId: fixture.member, requestId: 'privacy-delete-request-replay',
  }).created, false);
  assert.equal(getOwnDeletionRequests(database, fixture.member).requests.length, 1);
  assert.equal(getAdminDeletionRequests(database).requests[0].impact.activeRankingCycles, 1);
  assert.equal(getAdminDeletionRequests(database).requests[0].impact.unresolvedDisputes, 1);
  assert.equal(getAdminDeletionRequests(database).requests[0].impact.unsettledPayoutCents, 105_000);
  assert.equal(withdrawAccountDeletionRequest(database, {
    userId: fixture.member, deletionRequestId: request.id, requestId: 'privacy-delete-withdraw',
  }).status, 'withdrawn');
  assert.equal(getOwnDeletionRequests(database, fixture.member).requests[0].status, 'withdrawn');

  const activeRequest = createAccountDeletionRequest(database, {
    userId: fixture.member, requestId: 'privacy-delete-request-again',
  });
  assert.equal(activeRequest.created, true);
  assert.equal(reviewAccountDeletionRequest(database, {
    deletionRequestId: activeRequest.id, decision: 'in_review',
    reason: 'Review ranking, open dispute and retained award.',
    reviewerUserId: fixture.privacyReviewer, requestId: 'privacy-delete-start-review',
  }).status, 'in_review');
  assert.equal(reviewAccountDeletionRequest(database, {
    deletionRequestId: activeRequest.id, decision: 'approved',
    reason: 'Approve closure after retention and ranking review.',
    reviewerUserId: fixture.privacyReviewer, requestId: 'privacy-delete-approve',
  }).status, 'approved');

  assert.throws(() => completeAccountDeletionRequest(database, {
    deletionRequestId: activeRequest.id,
    acknowledgeRetainedRecords: true,
    reason: 'Same administrator cannot approve and execute closure.',
    reviewerUserId: fixture.privacyReviewer,
    requestId: 'privacy-delete-same-reviewer',
  }), (error) => error.code === 'PRIVACY_INDEPENDENT_REVIEW_REQUIRED');
  assert.throws(() => completeAccountDeletionRequest(database, {
    deletionRequestId: activeRequest.id,
    acknowledgeRetainedRecords: false,
    reason: 'Do not close until retention is reviewed.',
    reviewerUserId: fixture.privacyCloser,
    requestId: 'privacy-delete-no-ack',
  }), (error) => error.code === 'DATA_ERASURE_ACK_REQUIRED');
  const completed = completeAccountDeletionRequest(database, {
    deletionRequestId: activeRequest.id,
    acknowledgeRetainedRecords: true,
    reason: 'Reviewed retention, ranking, dispute and accounting effects.',
    reviewerUserId: fixture.privacyCloser,
    requestId: 'privacy-delete-complete',
  });
  assert.equal(completed.status, 'completed');
  assert.equal(completed.retainedRecords, true);
  assert.equal(completed.publicRankingPositionPreserved, true);
  assert.equal(completed.automaticDeletionPerformed, false);
  assert.equal(completed.impact.unresolvedDisputes, 1);
  assert.equal(completed.impact.unsettledPayoutCents, 105_000);

  const account = database.prepare('SELECT email, pseudonym, state, password_hash FROM users WHERE id = ?').get(fixture.member);
  assert.equal(account.state, 'closed');
  assert.equal(account.pseudonym, null);
  assert.match(account.email, /^closed-[a-f0-9]{32}@takecash\.invalid$/);
  assert.equal(database.prepare('SELECT revoked_at AS revokedAt FROM auth_sessions WHERE user_id = ?').get(fixture.member).revokedAt !== null, true);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_participants WHERE user_id = ?').get(fixture.member).count, 2);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_disputes WHERE user_id = ? AND state = \'open\'').get(fixture.member).count, 1);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_payouts WHERE user_id = ? AND state = \'waiting_funds\'').get(fixture.member).count, 1);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM video_ad_revenue_entries WHERE attempt_id = ?').get(fixture.attemptId).count, 1);

  const afterPublic = getPublicLeaderboard(database);
  const currentAfter = afterPublic.rows.map(({ position, pseudonym, validatedAds, rewardCents }) => ({
    position, pseudonym, validatedAds, rewardCents,
  }));
  assert.equal(currentAfter[0].position, currentBefore[0].position);
  assert.equal(currentAfter[0].validatedAds, currentBefore[0].validatedAds);
  assert.equal(currentAfter[0].pseudonym, 'Compte fermé');
  assert.equal(currentAfter[1].pseudonym, currentBefore[1].pseudonym);
  assert.equal(afterPublic.history[0].rows[0].pseudonym, 'Compte fermé');
  assert.equal(database.prepare('SELECT status FROM user_deletion_requests WHERE id = ?').get(activeRequest.id).status, 'completed');
  assert.ok(database.prepare("SELECT 1 FROM user_deletion_request_events WHERE deletion_request_id = ? AND action = 'completed'").get(activeRequest.id));
});

test('privacy export and request routes require the caller’s own authenticated session', async (t) => {
  const database = openDatabase(':memory:');
  insertMember(database, 'privacy-http-member');
  const session = createAuthenticatedSession(database, {
    userId: 'privacy-http-member', requestId: 'privacy-http-session',
  });
  const server = createApiServer({
    database,
    env: { NODE_ENV: 'test', TAKECASH_RATE_LIMIT_SECRET: 'synthetic-privacy-rate-secret' },
  });
  t.after(() => closeDatabase(database));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  server.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(`${origin}/api/privacy/data-export`)).status, 401);
  assert.equal((await fetch(`${origin}/api/privacy/deletion-requests`)).status, 401);
  const response = await fetch(`${origin}/api/privacy/data-export`, {
    headers: { Cookie: `takecash_session=${session.token}` },
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-disposition'), /attachment; filename="takecash-account-export-/);
  assert.equal((await response.json()).account.id, 'privacy-http-member');
  const post = await fetch(`${origin}/api/privacy/deletion-requests`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(post.status, 401);
});

test('admin privacy routes require authentication, recent MFA, and a different closure reviewer', async (t) => {
  const database = openDatabase(':memory:');
  insertMember(database, 'privacy-admin-http-member');
  const reviewer = createAdminSession(database, 'privacy-admin-http-reviewer', 'privacy-admin-http-review-session');
  const closer = createAdminSession(database, 'privacy-admin-http-closer', 'privacy-admin-http-close-session');
  const request = createAccountDeletionRequest(database, {
    userId: 'privacy-admin-http-member', requestId: 'privacy-admin-http-request',
  });
  const server = createApiServer({
    database,
    env: { NODE_ENV: 'test', TAKECASH_RATE_LIMIT_SECRET: 'synthetic-privacy-admin-rate-secret' },
  });
  t.after(() => closeDatabase(database));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  server.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(`${origin}/api/admin/privacy/deletion-requests`)).status, 403);
  const list = await fetch(`${origin}/api/admin/privacy/deletion-requests`, {
    headers: { Cookie: `takecash_session=${reviewer.token}` },
  });
  assert.equal(list.status, 200);
  assert.equal((await list.json()).requests[0].id, request.id);

  const review = await fetch(`${origin}/api/admin/privacy/deletion-requests/review`, {
    method: 'POST',
    headers: { Origin: origin, Cookie: `takecash_session=${reviewer.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      deletionRequestId: request.id, decision: 'approved',
      reason: 'Independent review of affected records and retention obligations.',
    }),
  });
  assert.equal(review.status, 200);
  assert.equal((await review.json()).status, 'approved');

  const sameReviewerClosure = await fetch(`${origin}/api/admin/privacy/deletion-requests/complete`, {
    method: 'POST',
    headers: { Origin: origin, Cookie: `takecash_session=${reviewer.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      deletionRequestId: request.id, acknowledgeRetainedRecords: true,
      reason: 'Attempt to close after own approval.',
    }),
  });
  assert.equal(sameReviewerClosure.status, 403);
  assert.equal((await sameReviewerClosure.json()).error, 'privacy_independent_review_required');

  const completion = await fetch(`${origin}/api/admin/privacy/deletion-requests/complete`, {
    method: 'POST',
    headers: { Origin: origin, Cookie: `takecash_session=${closer.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      deletionRequestId: request.id, acknowledgeRetainedRecords: true,
      reason: 'Separate closure action after reviewing retention and impact.',
    }),
  });
  assert.equal(completion.status, 200);
  assert.equal((await completion.json()).status, 'completed');
  assert.equal(database.prepare('SELECT state FROM users WHERE id = ?').get('privacy-admin-http-member').state, 'closed');
});
