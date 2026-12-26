import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { compressIndexes, encodeGif } from "../../../../src/utils/functions/plinko/gif";

const palette = new Uint8Array(768).map((_, i) => Math.floor(i / 3));

async function decode(width: number, height: number, pixels: Uint8Array) {
  const gif = encodeGif(width, height, palette, [
    { x: 0, y: 0, width, height, delay: 3, data: compressIndexes(pixels) },
  ]);

  return sharp(gif, { failOn: "warning" }).removeAlpha().extractChannel(0).raw().toBuffer();
}

describe("encodeGif", () => {
  test("round trips images that overflow the compression dictionary", async () => {
    let seed = 1;
    const pixels = new Uint8Array(200 * 200).map(() => {
      seed = (seed * 48271) % 2147483647;
      return seed & 255;
    });

    expect(Buffer.compare(await decode(200, 200, pixels), Buffer.from(pixels))).toBe(0);
  });

  test("round trips every small image size", async () => {
    for (let width = 1; width <= 600; width += 7) {
      const pixels = new Uint8Array(width).map((_, i) => (i * 7) & 255);

      expect(Buffer.compare(await decode(width, 1, pixels), Buffer.from(pixels))).toBe(0);
    }
  });
});
