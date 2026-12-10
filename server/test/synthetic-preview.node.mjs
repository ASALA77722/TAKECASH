import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getPrizeForRank, LEADERBOARD_GOAL_ADS } from '../leaderboard-service.mjs';
import { getSyntheticPreviewLeaderboard } from '../synthetic-preview.mjs';

test('private demo leaderboard fixture is visibly synthetic and carries no persisted or financial claims', () => {
  const response = getSyntheticPreviewLeaderboard(Date.parse('2026-12-08T12:00:00.000Z'));

  assert.equal(response.syntheticPreview, true);
  assert.equal(response.current.id, 'synthetic-preview-cycle-001');
  assert.equal(response.current.goalAds, LEADERBOARD_GOAL_ADS);
  assert.ok(response.current.validatedAds < LEADERBOARD_GOAL_ADS);
  assert.equal(response.rows.length, 12);
  assert.ok(response.rows.every((row, index) => row.pseudonym.startsWith('SYNTHÉTIQUE ·')));
  assert.ok(response.rows.every((row, index) => row.position === index + 1 && row.rewardCents === getPrizeForRank(index + 1)));
  assert.equal(response.history.length, 0);
  assert.equal(response.current.finalizedAt, null);
});
