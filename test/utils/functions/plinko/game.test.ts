import { describe, expect, test } from "vitest";
import {
  calculatePlinkoReturn,
  dropPlinkoBall,
  getNextPlinkoBalls,
  getNextPlinkoRisk,
  parsePlinkoBalls,
  parsePlinkoRisk,
  PLINKO_BALLS,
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
    expect(calculatePlinkoReturn(bet, [payout], multi)).toBe(expected);
  });

  test.each([
    [300_000, [1.5, 0.5, 3], 0, 500_000],
    [300_000, [1.5, 0.5, 3], 0.1, 545_000],
    [300_000, [0.5, 0.3, 0.5], 0.5, 130_000],
    [1000, [1.1, 1.1, 1.1], 0, 1100],
  ])("splits a bet of %i between %j with a %f multiplier", (bet, payouts, multi, expected) => {
    expect(calculatePlinkoReturn(bet, payouts, multi)).toBe(expected);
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

test("parses ball counts without mistaking bets for them", () => {
  expect(["x1", "X3", "x20"].map(parsePlinkoBalls)).toEqual([1, 3, 20]);
  expect(["3", "x4", "5b", "max", ""].map(parsePlinkoBalls)).toEqual(Array(5).fill(undefined));
});

test("cycles through every ball count", () => {
  expect(PLINKO_BALLS.map(getNextPlinkoBalls)).toEqual([...PLINKO_BALLS.slice(1), PLINKO_BALLS[0]]);
});
