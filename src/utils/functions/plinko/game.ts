import { randomInt } from "crypto";
import { PLINKO_PAYOUTS, PLINKO_ROWS, PlinkoRisk } from "./payouts";

export const PLINKO_RISKS = Object.keys(PLINKO_PAYOUTS) as PlinkoRisk[];

export const PLINKO_BALLS = [1, 3, 5, 7, 10, 20];

export function parsePlinkoRisk(value: string): PlinkoRisk | undefined {
  switch (value.toLowerCase()) {
    case "low":
    case "l":
      return "low";
    case "medium":
    case "med":
    case "m":
      return "medium";
    case "high":
    case "h":
      return "high";
  }
}

export function getNextPlinkoRisk(risk: PlinkoRisk): PlinkoRisk {
  return PLINKO_RISKS[(PLINKO_RISKS.indexOf(risk) + 1) % PLINKO_RISKS.length];
}

/** Parses a ball count such as x3, as a plain number would be mistaken for a bet */
export function parsePlinkoBalls(value: string): number | undefined {
  return PLINKO_BALLS.find((balls) => value.toLowerCase() === `x${balls}`);
}

export function getNextPlinkoBalls(balls: number): number {
  return PLINKO_BALLS[(PLINKO_BALLS.indexOf(balls) + 1) % PLINKO_BALLS.length];
}

/** Drops a ball with an even chance of bouncing either way on each row */
export function dropPlinkoBall(risk: PlinkoRisk, forceLose = false) {
  let path: boolean[];
  let payout: number;

  do {
    path = Array.from({ length: PLINKO_ROWS }, () => randomInt(2) === 1);
    payout = PLINKO_PAYOUTS[risk][path.filter(Boolean).length];
  } while (forceLose && payout >= 1);

  return { path, payout };
}

/**
 * Returns the total paid back to the player, with the bet split evenly between the balls.
 *
 * The gamble multiplier applies to each winning ball, so the ball count does not affect the RTP.
 */
export function calculatePlinkoReturn(bet: number, payouts: number[], multi: number): number {
  const getWinnings = (balls: number[]) =>
    Math.round((bet * balls.reduce((total, payout) => total + payout, 0)) / payouts.length);

  const winningBalls = payouts.filter((payout) => payout > 1);

  return getWinnings(payouts) + Math.round(getWinnings(winningBalls) * multi);
}
