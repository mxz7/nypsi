import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { renderPlinko } from "../../../../src/utils/functions/plinko/board";
import { PLINKO_PAYOUTS, PLINKO_ROWS } from "../../../../src/utils/functions/plinko/payouts";

const multipliers = PLINKO_PAYOUTS.medium;

function pathToSlot(slot: number) {
  return Array.from({ length: PLINKO_ROWS }, (_, row) => row < slot);
}

describe("renderPlinko", () => {
  test.each(multipliers.map((_, slot) => slot))("ends with slot %i outlined", async (slot) => {
    const { animation, still } = await renderPlinko(pathToSlot(slot), multipliers, () => 0.5);
    const { pages } = await sharp(animation, { animated: true }).metadata();

    for (const image of [sharp(animation, { page: pages - 1 }), sharp(still)]) {
      const pixels = await image.removeAlpha().raw().toBuffer();

      const outlined = multipliers.map((_, i) => {
        const x = 400 + (i - PLINKO_ROWS / 2) * 58;
        const offset = (511 * 800 + x) * 3;

        return Math.min(...pixels.subarray(offset, offset + 3)) > 235;
      });

      expect(outlined).toEqual(multipliers.map((_, i) => i === slot));
    }
  });

  test("plays once and reports how long the drop lasts", async () => {
    const { animation, duration } = await renderPlinko(pathToSlot(4), multipliers);
    const { delay, width, height } = await sharp(animation, { animated: true }).metadata();

    expect(animation.includes("NETSCAPE")).toBe(false);
    expect(delay.slice(0, -1).reduce((a, b) => a + b, 0)).toBe(duration);
    expect({ width, height: height / delay.length }).toEqual({ width: 800, height: 600 });
  });

  test("rejects paths and multipliers that do not fit the board", async () => {
    await expect(renderPlinko([true], multipliers)).rejects.toThrow("path");
    await expect(renderPlinko(pathToSlot(4), [1])).rejects.toThrow("multipliers");
  });
});
