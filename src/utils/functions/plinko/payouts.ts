export type PlinkoRisk = "low" | "medium" | "high";

export const PLINKO_ROWS = 12;

/** Payout of each slot from left to right */
export const PLINKO_PAYOUTS: Record<PlinkoRisk, number[]> = {
  low: [8, 3, 2, 1.4, 1.2, 1, 0.1, 1, 1.2, 1.4, 2, 3, 8],
  medium: [30, 9, 3, 1.5, 1.1, 0.6, 0.5, 0.6, 1.1, 1.5, 3, 9, 30],
  high: [200, 20, 6, 1.8, 0.7, 0.3, 0.2, 0.3, 0.7, 1.8, 6, 20, 200],
};
