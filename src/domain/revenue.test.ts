import { describe, expect, it } from 'vitest';
import { splitRevenue } from './revenue';

describe('splitRevenue', () => {
  it('répartit 1 € selon la clé proposée 70 / 20 / 10', () => {
    expect(splitRevenue(100)).toEqual({
      userCents: 70,
      platformCents: 20,
      reserveCents: 10,
      feesCents: 0,
      unallocatedCents: 0,
    });
  });

  it('soustrait les frais avant la répartition et conserve chaque centime', () => {
    const split = splitRevenue(1_000, undefined, 35);
    expect(split).toEqual({
      userCents: 675,
      platformCents: 193,
      reserveCents: 97,
      feesCents: 35,
      unallocatedCents: 0,
    });
    expect(split.userCents + split.platformCents + split.reserveCents + split.feesCents).toBe(1_000);
  });

  it('conserve le centime de répartition lors d’un montant qui ne tombe pas juste', () => {
    const split = splitRevenue(101);
    expect(split.userCents + split.platformCents + split.reserveCents + split.feesCents).toBe(101);
    expect(split.userCents).toBe(70);
    expect(split.platformCents).toBe(20);
    expect(split.reserveCents).toBe(11);
  });

  it('refuse les montants invalides et les clés qui ne totalisent pas 100 %', () => {
    expect(() => splitRevenue(-1)).toThrow(RangeError);
    expect(() => splitRevenue(10.5)).toThrow(RangeError);
    expect(() => splitRevenue(100, { userPercent: 60, platformPercent: 20, reservePercent: 10 })).toThrow(RangeError);
    expect(() => splitRevenue(100, { userPercent: 69.5, platformPercent: 20, reservePercent: 10.5 })).toThrow(RangeError);
    expect(() => splitRevenue(100, undefined, 101)).toThrow(RangeError);
  });
});
