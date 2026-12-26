import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { renderPlinko } from "../../../../src/utils/functions/plinko/board";
import { PLINKO_PAYOUTS, PLINKO_ROWS } from "../../../../src/utils/functions/plinko/payouts";

const multipliers = PLINKO_PAYOUTS.medium;

function pathToSlot(slot: number) {
  return Array.from({ length: PLINKO_ROWS }, (_, row) => row < slot);
}

async function getOutlinedSlots(image: sharp.Sharp) {
  const pixels = await image.removeAlpha().raw().toBuffer();

  return multipliers.flatMap((_, slot) => {
    const x = 400 + (slot - PLINKO_ROWS / 2) * 58;
    const offset = (511 * 800 + x) * 3;

    return Math.min(...pixels.subarray(offset, offset + 3)) > 235 ? [slot] : [];
  });
}

describe("renderPlinko", () => {
  test.each([...multipliers.map((_, slot) => [slot]), [2, 6, 11], [5, 6, 6, 7, 12]])(
    "ends with every landed slot outlined for %j",
    async (...slots) => {
      const paths = slots.map(pathToSlot);
      const { animation, still } = await renderPlinko(paths, multipliers, () => 0.5);
      const { pages } = await sharp(animation, { animated: true }).metadata();

      for (const image of [sharp(animation, { page: pages - 1 }), sharp(still)]) {
        expect(await getOutlinedSlots(image)).toEqual([...new Set(slots)]);
      }
    },
  );

  test.each([1, 5])("plays once and reports how long %i balls last", async (balls) => {
    const paths = Array.from({ length: balls }, () => pathToSlot(4));
    const { animation, duration } = await renderPlinko(paths, multipliers);
    const { delay, width, height } = await sharp(animation, { animated: true }).metadata();

    expect(animation.includes("NETSCAPE")).toBe(false);
    expect(delay.slice(0, -1).reduce((a, b) => a + b, 0)).toBe(duration);
    expect({ width, height: height / delay.length }).toEqual({ width: 800, height: 600 });
  });

  test("rejects paths and multipliers that do not fit the board", async () => {
    await expect(renderPlinko([], multipliers)).rejects.toThrow("path");
    await expect(renderPlinko([[true]], multipliers)).rejects.toThrow("path");
    await expect(renderPlinko([pathToSlot(4)], [1])).rejects.toThrow("multipliers");
  });
});
