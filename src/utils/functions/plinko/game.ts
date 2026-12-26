import { randomInt } from "crypto";
import { PLINKO_PAYOUTS, PLINKO_ROWS, PlinkoRisk } from "./payouts";

export const PLINKO_RISKS = Object.keys(PLINKO_PAYOUTS) as PlinkoRisk[];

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

/** Drops a ball with an even chance of bouncing either way on each row */
export function dropPlinkoBall(risk: PlinkoRisk, forceLose = false) {
  let path: boolean[];
  let payout: number;

  do {
    path = Array.from({ length: PLINKO_ROWS }, () => randomInt(2) === 1);
    payout = PLINKO_PAYOUTS[risk][path.filter(Boolean).length];
  } while (forceLose && payout > 1);

  return { path, payout };
}

/** Returns the total paid back to the player, with the gamble multiplier applied to wins */
export function calculatePlinkoReturn(bet: number, payout: number, multi: number): number {
  const winnings = Math.round(bet * payout);

  if (payout <= 1) return winnings;

  return winnings + Math.round(winnings * multi);
}
