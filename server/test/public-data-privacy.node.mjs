import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closeDatabase, openDatabase } from '../db.mjs';
import { getAdminUsers } from '../admin-service.mjs';
import { getPublicLeaderboard } from '../leaderboard-service.mjs';

function insertMember(database, id, pseudonym = null) {
  const timestamp = '2026-12-08T00:00:00.000Z';
  database.prepare(`
    INSERT INTO users (
      id, email, pseudonym, password_salt, password_hash,
      password_n, password_r, password_p, role, state, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 32768, 8, 1, 'member', 'active', ?, ?)
  `).run(id, `${id}@example.test`, pseudonym, Buffer.alloc(16, 1), Buffer.alloc(32, 2), timestamp, timestamp);
}

function insertContest(database, {
  id, cycleNumber, phase, validatedAds, startedAt,
}) {
  const targetReachedAt = phase === 'finalized' ? '2026-12-07T00:00:00.000Z' : null;
  const reviewEndsAt = phase === 'finalized' ? '2026-12-08T00:00:00.000Z' : null;
  const finalizedAt = phase === 'finalized' ? '2026-12-08T00:00:00.000Z' : null;
  database.prepare(`
    INSERT INTO leaderboard_contests (
      id, cycle_number, target_video_ads, validated_video_ads, phase,
      started_at, target_reached_at, review_ends_at, finalized_at, created_at
    ) VALUES (?, ?, 1500000, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, cycleNumber, validatedAds, phase, startedAt, targetReachedAt,
    reviewEndsAt, finalizedAt, startedAt);
}

test('public leaderboard pseudonyms never expose member ID fragments, including legacy snapshots', (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));

  const privateMemberId = 'abcdef12-3456-4789-abcd-abcdef123456';
  insertMember(database, privateMemberId);
  insertContest(database, {
    id: 'finished-cycle', cycleNumber: 1, phase: 'finalized', validatedAds: 1_500_000,
    startedAt: '2026-12-01T00:00:00.000Z',
  });
  insertContest(database, {
    id: 'active-cycle', cycleNumber: 2, phase: 'active', validatedAds: 4,
    startedAt: '2026-12-08T00:00:00.000Z',
  });
  database.prepare(`
    INSERT INTO contest_participants (contest_id, user_id, validated_video_ads, last_counted_at)
    VALUES ('active-cycle', ?, 4, '2026-12-08T00:01:00.000Z')
  `).run(privateMemberId);

  database.prepare(`
    INSERT INTO leaderboard_snapshots (
      id, contest_id, kind, revision, generated_at, rules_version
    ) VALUES ('legacy-final-snapshot', 'finished-cycle', 'final', 1, '2026-12-08T00:00:00.000Z', 'leaderboard-v1')
  `).run();
  database.prepare(`
    INSERT INTO leaderboard_snapshot_rows (
      snapshot_id, user_id, position, pseudonym_snapshot,
      validated_video_ads, prize_cents, tie_break_at
    ) VALUES ('legacy-final-snapshot', ?, 1, 'Membre-abcdef', 1500000, 105000, '2026-12-07T00:00:00.000Z')
  `).run(privateMemberId);

  const response = getPublicLeaderboard(database);
  assert.equal(response.rows[0].pseudonym, 'Participant 01');
  assert.equal(response.history[0].rows[0].pseudonym, 'Participant 01');
  assert.doesNotMatch(JSON.stringify(response), /abcdef/i);
});

test('administrator user listing uses a neutral fallback and omits contact and credential data', (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));
  const privateMemberId = 'abcdef12-3456-4789-abcd-abcdef123456';
  insertMember(database, privateMemberId);

  const response = getAdminUsers(database);
  assert.equal(response.total, 1);
  assert.equal(response.users[0].pseudonym, 'Membre sans pseudo');
  assert.deepEqual(Object.keys(response.users[0]).sort(), [
    'createdAt', 'id', 'pseudonym', 'role', 'state', 'validatedVideos',
  ]);
  assert.doesNotMatch(response.users[0].pseudonym, /abcdef/i);
});
