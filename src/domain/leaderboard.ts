export const LEADERBOARD_GOAL_ADS = 1_500_000;
export const REVIEW_WINDOW_MS = 24 * 60 * 60 * 1000;
export const REWARD_WINNER_COUNT = 100;

export type PrizeTier = { firstRank: number; lastRank: number; rewardCents: number };

export const PRIZE_TIERS: readonly PrizeTier[] = [
  { firstRank: 1, lastRank: 1, rewardCents: 105_000 },
  { firstRank: 2, lastRank: 2, rewardCents: 52_500 },
  { firstRank: 3, lastRank: 3, rewardCents: 28_000 },
  { firstRank: 4, lastRank: 10, rewardCents: 7_000 },
  { firstRank: 11, lastRank: 20, rewardCents: 3_500 },
  { firstRank: 21, lastRank: 50, rewardCents: 1_400 },
  { firstRank: 51, lastRank: 100, rewardCents: 700 },
];

export const PRIZE_BUDGET_CENTS = PRIZE_TIERS.reduce(
  (sum, tier) => sum + (tier.lastRank - tier.firstRank + 1) * tier.rewardCents,
  0,
);

export type ContestParticipant = {
  userId: string;
  pseudonym: string;
  validatedAds: number;
  lastCountedAt: string;
};

export function getPrizeForRank(rank: number): number {
  if (!Number.isSafeInteger(rank) || rank < 1 || rank > REWARD_WINNER_COUNT) return 0;
  return PRIZE_TIERS.find((tier) => rank >= tier.firstRank && rank <= tier.lastRank)?.rewardCents ?? 0;
}

export function getPrizeWinnerCount(): number {
  return PRIZE_TIERS.reduce((sum, tier) => sum + tier.lastRank - tier.firstRank + 1, 0);
}

export function calculateProgress(validatedAds: number, goalAds = LEADERBOARD_GOAL_ADS) {
  const safeGoal = Number.isSafeInteger(goalAds) && goalAds > 0 ? goalAds : LEADERBOARD_GOAL_ADS;
  const safeCount = Number.isFinite(validatedAds) ? Math.max(0, Math.min(Math.floor(validatedAds), safeGoal)) : 0;
  const remainingAds = safeGoal - safeCount;
  const percentage = safeCount / safeGoal * 100;
  return {
    validatedAds: safeCount,
    remainingAds,
    percentage,
    roundedPercentage: Math.round(percentage),
    isNearGoal: percentage >= 90 && remainingAds > 0,
    isComplete: remainingAds === 0,
  };
}

export function rankParticipants(participants: ContestParticipant[]) {
  return [...participants]
    .sort((left, right) => {
      if (right.validatedAds !== left.validatedAds) return right.validatedAds - left.validatedAds;
      const timeOrder = left.lastCountedAt.localeCompare(right.lastCountedAt);
      return timeOrder || left.userId.localeCompare(right.userId);
    })
    .map((participant, index) => ({
      ...participant,
      position: index + 1,
      rewardCents: getPrizeForRank(index + 1),
    }));
}
