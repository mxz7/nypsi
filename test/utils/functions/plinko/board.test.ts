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

async function getCountedSlots(image: Buffer) {
  const pixels = await sharp(image).removeAlpha().raw().toBuffer();

  return multipliers.flatMap((_, slot) => {
    const left = 400 + (slot - PLINKO_ROWS / 2) * 58 - 26;

    for (let y = 566; y < 592; y++) {
      for (let x = left; x < left + 52; x++) {
        const offset = (y * 800 + x) * 3;

        if (Math.min(...pixels.subarray(offset, offset + 3)) > 235) return [slot];
      }
    }

    return [];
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

  test.each([1, 5, 20])("plays once and reports how long %i balls last", async (balls) => {
    const paths = Array.from({ length: balls }, () => pathToSlot(4));
    const { animation, duration } = await renderPlinko(paths, multipliers);
    const { delay, width, height } = await sharp(animation, { animated: true }).metadata();

    expect(animation.includes("NETSCAPE")).toBe(false);
    expect(delay.slice(0, -1).reduce((a, b) => a + b, 0)).toBe(duration);
    expect({ width, height: height / delay.length }).toEqual({ width: 800, height: 600 });
  });

  test("counts the balls in each slot when there are several", async () => {
    const single = await renderPlinko([pathToSlot(2)], multipliers);
    const several = await renderPlinko([2, 6, 6].map(pathToSlot), multipliers);

    expect(await getCountedSlots(single.still)).toEqual([]);
    expect(await getCountedSlots(several.still)).toEqual([2, 6]);
  });

  test("drops the maximum number of balls in about the time 10 take", async () => {
    const drop = (balls: number) =>
      renderPlinko(
        Array.from({ length: balls }, () => pathToSlot(6)),
        multipliers,
      );

    expect((await drop(20)).duration).toBeLessThan((await drop(10)).duration * 1.1);
  });

  test("rejects paths and multipliers that do not fit the board", async () => {
    await expect(renderPlinko([], multipliers)).rejects.toThrow("path");
    await expect(renderPlinko(Array(21).fill(pathToSlot(4)), multipliers)).rejects.toThrow("path");
    await expect(renderPlinko([[true]], multipliers)).rejects.toThrow("path");
    await expect(renderPlinko([pathToSlot(4)], [1])).rejects.toThrow("multipliers");
  });
});
