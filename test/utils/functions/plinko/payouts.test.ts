import { expect, test } from "vitest";
import { PLINKO_PAYOUTS } from "../../../../src/utils/functions/plinko/payouts";

const slotWeights = [1, 12, 66, 220, 495, 792, 924, 792, 495, 220, 66, 12, 1];

test.each(Object.entries(PLINKO_PAYOUTS))("%s risk has a base return of 87.5%%", (_, payouts) => {
  const total = payouts.reduce((sum, payout, slot) => sum + payout * slotWeights[slot], 0);

  expect(Math.abs(total / 4096 - 0.875)).toBeLessThan(0.01);
});

test.each(Object.entries(PLINKO_PAYOUTS))("%s risk has mirrored slots", (_, payouts) => {
  expect(payouts).toHaveLength(slotWeights.length);
  expect(payouts).toEqual([...payouts].reverse());
});
