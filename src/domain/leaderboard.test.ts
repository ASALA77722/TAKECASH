import { describe, expect, it } from 'vitest';
import {
  LEADERBOARD_GOAL_ADS,
  PRIZE_BUDGET_CENTS,
  PRIZE_TIERS,
  REWARD_WINNER_COUNT,
  calculateProgress,
  getPrizeForRank,
  getPrizeWinnerCount,
  rankParticipants,
} from './leaderboard';

describe('barème du classement vidéo', () => {
  it('prévoit exactement 100 rangs et 3 465 € au total, sans déclarer le budget financé', () => {
    expect(REWARD_WINNER_COUNT).toBe(100);
    expect(getPrizeWinnerCount()).toBe(100);
    expect(PRIZE_BUDGET_CENTS).toBe(346_500);
    expect(PRIZE_TIERS.flatMap((tier) => Array.from(
      { length: tier.lastRank - tier.firstRank + 1 },
      (_, index) => tier.firstRank + index,
    ))).toEqual(Array.from({ length: 100 }, (_, index) => index + 1));
  });

  it('applique le barème fixe par rang sans arrondis', () => {
    expect([1, 2, 3, 4, 10, 11, 20, 21, 50, 51, 100, 101].map(getPrizeForRank)).toEqual([
      105_000, 52_500, 28_000, 7_000, 7_000, 3_500, 3_500, 1_400, 1_400, 700, 700, 0,
    ]);
  });
});

describe('progression et rangs du compteur vidéo', () => {
  it('mesure un objectif fixe de 1 500 000 vidéos et plafonne l’affichage à 100 %', () => {
    expect(LEADERBOARD_GOAL_ADS).toBe(1_500_000);
    expect(calculateProgress(750_000).roundedPercentage).toBe(50);
    expect(calculateProgress(750_000).remainingAds).toBe(750_000);
    expect(calculateProgress(2_000_000).percentage).toBe(100);
    expect(calculateProgress(-10).validatedAds).toBe(0);
  });

  it('départage les égalités par premier horodatage de validation puis identifiant stable', () => {
    const rows = rankParticipants([
      { userId: 'b', pseudonym: 'B', validatedAds: 10, lastCountedAt: '2026-01-01T12:00:02.000Z' },
      { userId: 'c', pseudonym: 'C', validatedAds: 10, lastCountedAt: '2026-01-01T12:00:01.000Z' },
      { userId: 'a', pseudonym: 'A', validatedAds: 10, lastCountedAt: '2026-01-01T12:00:01.000Z' },
    ]);
    expect(rows.map((row) => row.userId)).toEqual(['a', 'c', 'b']);
  });
});
