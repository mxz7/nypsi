import { describe, expect, test } from "vitest";
import {
  calculatePlinkoReturn,
  dropPlinkoBall,
  getNextPlinkoRisk,
  parsePlinkoRisk,
  PLINKO_RISKS,
} from "../../../../src/utils/functions/plinko/game";
import { PLINKO_PAYOUTS } from "../../../../src/utils/functions/plinko/payouts";

describe("calculatePlinkoReturn", () => {
  test.each([
    [100_000, 0.7, 0.1, 70_000],
    [100_000, 1.3, 0, 130_000],
    [100_000, 2.5, 0.1, 275_000],
    [100_000, 40, 0.35, 5_400_000],
    [100_000, 1, 0.35, 100_000],
    [10, 1.3, 0, 13],
  ])("bet %i at %fx with a %f multiplier returns %i", (bet, payout, multi, expected) => {
    expect(calculatePlinkoReturn(bet, payout, multi)).toBe(expected);
  });
});

describe("dropPlinkoBall", () => {
  test.each(PLINKO_RISKS)("pays the slot the %s risk path ends in", (risk) => {
    for (let i = 0; i < 100; i++) {
      const { path, payout } = dropPlinkoBall(risk);

      expect(path).toHaveLength(12);
      expect(payout).toBe(PLINKO_PAYOUTS[risk][path.filter(Boolean).length]);
    }
  });

  test("never wins when forced to lose", () => {
    for (let i = 0; i < 300; i++) expect(dropPlinkoBall("low", true).payout).toBeLessThan(1);
  });
});

test("parses risk names without mistaking bets for them", () => {
  expect(["low", "M", "high", "h"].map(parsePlinkoRisk)).toEqual(["low", "medium", "high", "high"]);
  expect(["1m", "max", "half", "all", ""].map(parsePlinkoRisk)).toEqual(Array(5).fill(undefined));
});

test("cycles through every risk", () => {
  expect(PLINKO_RISKS.map(getNextPlinkoRisk)).toEqual(["medium", "high", "low"]);
});
