import { getPrizeForRank, LEADERBOARD_GOAL_ADS } from './leaderboard-service.mjs';

const SYNTHETIC_RANKS = [
  24_500, 21_450, 18_900, 16_200, 13_700, 11_850,
  10_200, 8_750, 7_300, 5_900, 4_400, 3_200,
];

/**
 * A display-only fixture for a private preview. It is never written to SQLite,
 * never creates provider events, and may only be selected behind the private
 * demo access gate in the API runtime.
 */
export function getSyntheticPreviewLeaderboard(now = Date.now()) {
  const startedAt = new Date(now - 3 * 24 * 60 * 60 * 1000).toISOString();
  const validatedAds = SYNTHETIC_RANKS.reduce((total, count) => total + count, 0);

  return {
    syntheticPreview: true,
    current: {
      id: 'synthetic-preview-cycle-001',
      cycleNumber: 1,
      goalAds: LEADERBOARD_GOAL_ADS,
      validatedAds,
      phase: 'active',
      startedAt,
      targetReachedAt: null,
      reviewEndsAt: null,
      finalizedAt: null,
    },
    rows: SYNTHETIC_RANKS.map((count, index) => ({
      position: index + 1,
      pseudonym: `SYNTHÉTIQUE · TEST ${String(index + 1).padStart(3, '0')}`,
      validatedAds: count,
      rewardCents: getPrizeForRank(index + 1),
    })),
    history: [],
  };
}
