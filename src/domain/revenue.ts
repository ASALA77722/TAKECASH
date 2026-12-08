export type RevenueSplit = {
  userCents: number;
  platformCents: number;
  reserveCents: number;
  feesCents: number;
  unallocatedCents: number;
};

export type SplitPercentages = {
  userPercent: number;
  platformPercent: number;
  reservePercent: number;
};

/**
 * Calculates a proposed gross-revenue allocation using integer cents.
 * This helper is not wired to a wallet or provider and must not be used to
 * promise or book money before partner revenue is actually received.
 */
export function splitRevenue(
  grossCents: number,
  percentages: SplitPercentages = {
    userPercent: 70,
    platformPercent: 20,
    reservePercent: 10,
  },
  feesCents = 0,
): RevenueSplit {
  if (!Number.isSafeInteger(grossCents) || grossCents < 0) {
    throw new RangeError('Le montant brut doit être un nombre entier de centimes positif.');
  }
  if (!Number.isSafeInteger(feesCents) || feesCents < 0 || feesCents > grossCents) {
    throw new RangeError('Les frais doivent être des centimes valides et ne pas dépasser le montant brut.');
  }

  const values = [percentages.userPercent, percentages.platformPercent, percentages.reservePercent];
  const total = values.reduce((sum, value) => sum + value, 0);
  const validPercentages = values.every((value) => Number.isSafeInteger(value) && value >= 0 && value <= 100);
  if (!validPercentages || total !== 100) {
    throw new RangeError('Les pourcentages entiers doivent être positifs et totaliser 100 %.');
  }

  const netCents = BigInt(grossCents - feesCents);
  const userCents = Number((netCents * BigInt(percentages.userPercent)) / 100n);
  const platformCents = Number((netCents * BigInt(percentages.platformPercent)) / 100n);
  const reserveCents = Number(netCents) - userCents - platformCents;

  return {
    userCents,
    platformCents,
    reserveCents,
    feesCents,
    unallocatedCents: grossCents - userCents - platformCents - reserveCents - feesCents,
  };
}
