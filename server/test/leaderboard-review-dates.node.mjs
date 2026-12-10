import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closeDatabase, openDatabase } from '../db.mjs';
import { createFundingPoolReconciliation, reviewFundingPoolReconciliation } from '../financial-service.mjs';
import {
  approveContestFinalization,
  createDispute,
  finalizeExpiredContests,
  getPrizeForRank,
  startInitialContest,
} from '../leaderboard-service.mjs';

const REVIEW_WINDOW_MS = 24 * 60 * 60 * 1000;
const TARGET_REACHED_AT = Date.UTC(2035, 0, 1, 0, 0, 0);
const TARGET_REACHED_ISO = new Date(TARGET_REACHED_AT).toISOString();
const VALID_DEADLINE = new Date(TARGET_REACHED_AT + REVIEW_WINDOW_MS).toISOString();

function insertUser(database, { id, role, createdAt = TARGET_REACHED_ISO, pseudonym = id }) {
  database.prepare(`
    INSERT INTO users (
      id, email, pseudonym, password_salt, password_hash,
      password_n, password_r, password_p, role, state, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 32768, 8, 1, ?, 'active', ?, ?)
  `).run(
    id,
    `${id}@example.test`,
    pseudonym,
    Buffer.alloc(16, 1),
    Buffer.alloc(32, 2),
    role,
    createdAt,
    createdAt,
  );
}

function seedPoolFunding(database, prefix) {
  const submitterId = `${prefix}-funding-submitter`;
  const reviewerId = `${prefix}-funding-reviewer`;
  const providerId = `${prefix}-funding-provider`;
  insertUser(database, { id: submitterId, role: 'admin', pseudonym: 'Pool submitter' });
  insertUser(database, { id: reviewerId, role: 'admin', pseudonym: 'Pool reviewer' });
  const timestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO advertising_providers (
      id, display_name, state, rewarded_traffic_authorized_at,
      cash_rewards_authorized_at, approved_by_user_id, approved_at, created_at
    ) VALUES (?, 'Isolated review-date fixture', 'approved', ?, ?, ?, ?, ?)
  `).run(providerId, timestamp, timestamp, reviewerId, timestamp, timestamp);
  const receipt = createFundingPoolReconciliation(database, {
    providerId, amountCents: 346_500, externalReference: `${prefix}-receipt`,
    idempotencyKey: `${prefix}-funding-key`, evidenceReference: `fixture://${prefix}/receipt`,
    evidenceSha256: 'f'.repeat(64), evidenceReason: 'Test-only receipt proof.',
    submittedByUserId: submitterId, requestId: `${prefix}-pool-submit`,
  });
  reviewFundingPoolReconciliation(database, {
    reconciliationId: receipt.id, evidenceId: receipt.evidenceId,
    decision: 'approved', reason: 'Test-only independent approval.',
    reviewerUserId: reviewerId, requestId: `${prefix}-pool-review`,
  });
}

function startFundedContest(database, adminId, requestId, prefix) {
  seedPoolFunding(database, prefix);
  return startInitialContest(database, adminId, requestId);
}

function createCompleteProvisionalCycle(database, { prefix, reviewEndsAt = VALID_DEADLINE }) {
  const adminId = `${prefix}-admin`;
  insertUser(database, { id: adminId, role: 'admin' });
  const contest = startFundedContest(database, adminId, `${prefix}-start`, prefix);
  database.prepare(`
    UPDATE leaderboard_contests
    SET validated_video_ads = 1500000, phase = 'provisional',
      target_reached_at = ?, review_ends_at = ?
    WHERE id = ?
  `).run(TARGET_REACHED_ISO, reviewEndsAt, contest.id);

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
  const snapshotId = `${prefix}-provisional-snapshot`;
  database.prepare(`
    INSERT INTO leaderboard_snapshots (
      id, contest_id, kind, revision, generated_at, generated_by_user_id, rules_version
    ) VALUES (?, ?, 'provisional', 1, ?, ?, 'leaderboard-v1')
  `).run(snapshotId, contest.id, TARGET_REACHED_ISO, adminId);

  const firstMemberId = `${prefix}-member-001`;
  for (let position = 1; position <= 100; position += 1) {
    const userId = `${prefix}-member-${String(position).padStart(3, '0')}`;
    insertUser(database, { id: userId, role: 'member' });
    insertParticipant.run(contest.id, userId, TARGET_REACHED_ISO);
    insertSnapshotRow.run(
      snapshotId,
      userId,
      position,
      `Participant ${position}`,
      getPrizeForRank(position),
      TARGET_REACHED_ISO,
    );
  }

  return { adminId, contestId: contest.id, firstMemberId, snapshotId };
}

function setReviewEndsAt(database, contestId, value) {
  if (value !== null) {
    database.prepare('UPDATE leaderboard_contests SET review_ends_at = ? WHERE id = ?').run(value, contestId);
    return;
  }
  // The production CHECK requires a value for provisional cycles. Disable only
  // that check on this disposable in-memory database to cover corrupt/missing data.
  database.pragma('ignore_check_constraints = ON');
  try {
    database.prepare('UPDATE leaderboard_contests SET review_ends_at = NULL WHERE id = ?').run(contestId);
  } finally {
    database.pragma('ignore_check_constraints = OFF');
  }
}

function approve(database, fixture, now) {
  return approveContestFinalization(database, {
    contestId: fixture.contestId,
    reviewerUserId: fixture.adminId,
    reason: 'Independent date validation regression test.',
    requestId: 'review-date-regression',
    now,
  });
}

function newMemoryDatabase() {
  return openDatabase(':memory:');
}

test('approval and automatic finalization fail closed for empty, malformed, and missing review dates', () => {
  const invalidDates = [
    ['empty', ''],
    ['malformed', 'not-a-valid-review-date'],
    ['missing', null],
  ];

  for (const [label, value] of invalidDates) {
    const database = newMemoryDatabase();
    try {
      const fixture = createCompleteProvisionalCycle(database, { prefix: `invalid-${label}` });
      setReviewEndsAt(database, fixture.contestId, value);
      const oneHourAfterTarget = TARGET_REACHED_AT + 60 * 60 * 1000;

      assert.throws(
        () => approve(database, fixture, oneHourAfterTarget),
        (error) => error.code === 'FINALIZATION_NOT_DUE',
        `${label}: administrative approval must reject the invalid deadline`,
      );
      assert.deepEqual(
        finalizeExpiredContests(database, oneHourAfterTarget),
        [{ cycleNumber: 1, status: 'held_invalid_review_end' }],
        `${label}: automatic finalization must report and hold the invalid deadline`,
      );
      assert.equal(database.prepare('SELECT phase FROM leaderboard_contests WHERE id = ?').get(fixture.contestId).phase, 'provisional');
      assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_finalization_reviews WHERE contest_id = ?').get(fixture.contestId).count, 0);
      assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_payouts WHERE contest_id = ?').get(fixture.contestId).count, 0);
      assert.equal(database.prepare("SELECT COUNT(*) AS count FROM leaderboard_snapshots WHERE contest_id = ? AND kind = 'final'").get(fixture.contestId).count, 0);
      assert.equal(database.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE target_id = ? AND action = 'contest.finalization_held_invalid_review_end'").get(fixture.contestId).count, 1);
      assert.deepEqual(finalizeExpiredContests(database, oneHourAfterTarget), [
        { cycleNumber: 1, status: 'held_invalid_review_end' },
      ]);
      assert.equal(database.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE target_id = ? AND action = 'contest.finalization_held_invalid_review_end'").get(fixture.contestId).count, 1);
    } finally {
      closeDatabase(database);
    }
  }
});

test('second-audit whitespace scenario cannot finalize a complete 100-person snapshot one hour after target', () => {
  const database = newMemoryDatabase();
  try {
    const fixture = createCompleteProvisionalCycle(database, {
      prefix: 'whitespace-one-hour',
      reviewEndsAt: ' ',
    });
    const oneHourAfterTarget = TARGET_REACHED_AT + 60 * 60 * 1000;

    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_participants WHERE contest_id = ?').get(fixture.contestId).count, 100);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM leaderboard_snapshot_rows WHERE snapshot_id = ?').get(fixture.snapshotId).count, 100);
    assert.throws(
      () => approve(database, fixture, oneHourAfterTarget),
      (error) => error.code === 'FINALIZATION_NOT_DUE',
    );
    assert.deepEqual(finalizeExpiredContests(database, oneHourAfterTarget), [
      { cycleNumber: 1, status: 'held_invalid_review_end' },
    ]);
    assert.equal(database.prepare('SELECT phase FROM leaderboard_contests WHERE id = ?').get(fixture.contestId).phase, 'provisional');
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_payouts WHERE contest_id = ?').get(fixture.contestId).count, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM leaderboard_snapshots WHERE contest_id = ? AND kind = 'final'").get(fixture.contestId).count, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM contest_finalization_reviews WHERE contest_id = ?").get(fixture.contestId).count, 0);
  } finally {
    closeDatabase(database);
  }
});

test('a valid future deadline blocks approval and automatic finalization', () => {
  const database = newMemoryDatabase();
  try {
    const futureDeadline = new Date(TARGET_REACHED_AT + REVIEW_WINDOW_MS).toISOString();
    const fixture = createCompleteProvisionalCycle(database, {
      prefix: 'future-valid-deadline',
      reviewEndsAt: futureDeadline,
    });
    const beforeDeadline = TARGET_REACHED_AT + REVIEW_WINDOW_MS - 1;

    assert.throws(() => approve(database, fixture, beforeDeadline), (error) => error.code === 'FINALIZATION_NOT_DUE');
    assert.deepEqual(finalizeExpiredContests(database, beforeDeadline), []);
    assert.equal(database.prepare('SELECT phase FROM leaderboard_contests WHERE id = ?').get(fixture.contestId).phase, 'provisional');
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_payouts WHERE contest_id = ?').get(fixture.contestId).count, 0);
  } finally {
    closeDatabase(database);
  }
});

test('an expired valid deadline follows normal approval and finalization; repeated finalization changes nothing', () => {
  const database = newMemoryDatabase();
  try {
    const fixture = createCompleteProvisionalCycle(database, { prefix: 'expired-valid-deadline' });
    seedPoolFunding(database, 'expired-valid-deadline-renewal');
    const atDeadline = TARGET_REACHED_AT + REVIEW_WINDOW_MS;
    const approval = approve(database, fixture, atDeadline);

    assert.equal(approval.review.decision, 'approved');
    assert.deepEqual(approval.results, [{ cycleNumber: 1, status: 'finalized', nextCycle: 2 }]);
    assert.equal(database.prepare('SELECT phase FROM leaderboard_contests WHERE id = ?').get(fixture.contestId).phase, 'finalized');
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM contest_payouts WHERE contest_id = ? AND state = 'waiting_funds'").get(fixture.contestId).count, 100);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM contest_payouts WHERE contest_id = ? AND state = 'paid'").get(fixture.contestId).count, 0);

    const payoutCountBefore = database.prepare('SELECT COUNT(*) AS count FROM contest_payouts WHERE contest_id = ?').get(fixture.contestId).count;
    assert.deepEqual(finalizeExpiredContests(database, atDeadline + 60_000), []);
    assert.equal(database.prepare('SELECT phase FROM leaderboard_contests WHERE id = ?').get(fixture.contestId).phase, 'finalized');
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_payouts WHERE contest_id = ?').get(fixture.contestId).count, payoutCountBefore);
  } finally {
    closeDatabase(database);
  }
});

test('a valid open dispute still suspends finalization after the review window expires', () => {
  const database = newMemoryDatabase();
  try {
    const fixture = createCompleteProvisionalCycle(database, { prefix: 'open-dispute-hold' });
    const deadline = TARGET_REACHED_AT + REVIEW_WINDOW_MS;
    const dispute = createDispute(database, {
      userId: fixture.firstMemberId,
      contestId: fixture.contestId,
      category: 'classement',
      message: 'Demande de revue avant la date limite.',
      requestId: 'open-dispute-before-deadline',
      now: () => deadline - 1,
    });
    assert.equal(dispute.state, 'open');

    assert.deepEqual(finalizeExpiredContests(database, deadline), [
      { cycleNumber: 1, status: 'held_open_disputes', unresolvedDisputes: 1 },
    ]);
    assert.throws(
      () => approve(database, fixture, deadline),
      (error) => error.code === 'FINALIZATION_HAS_OPEN_DISPUTES',
    );
    assert.equal(database.prepare('SELECT phase FROM leaderboard_contests WHERE id = ?').get(fixture.contestId).phase, 'provisional');
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_payouts WHERE contest_id = ?').get(fixture.contestId).count, 0);
  } finally {
    closeDatabase(database);
  }
});
