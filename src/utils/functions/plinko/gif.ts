const CLEAR_CODE = 256;
const END_CODE = 257;
const MAX_CODES = 4096;
const TABLE_BITS = 14;
const TABLE_SIZE = 1 << TABLE_BITS;

/** Palette index that leaves the pixel from the previous frame in place */
export const TRANSPARENT_INDEX = 255;

export interface GifFrame {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Duration in hundredths of a second */
  delay: number;
  data: Buffer;
}

// A hash table small enough to stay in the CPU cache, unlike an array of every possible key.
// Entries hold (generation << 12 | code), so resetting the dictionary only bumps the generation
const dictionary = new Uint32Array(TABLE_SIZE);
const dictionaryKeys = new Uint32Array(TABLE_SIZE);
let generation = 0;

function nextGeneration() {
  generation++;

  if (generation >= 1 << 20) {
    dictionary.fill(0);
    generation = 1;
  }
}

/** Finds the slot holding a key, or the empty slot where it belongs */
function findSlot(key: number) {
  let slot = Math.imul(key, 0x9e3779b1) >>> (32 - TABLE_BITS);

  while (dictionary[slot] >>> 12 === generation && dictionaryKeys[slot] !== key) {
    slot = (slot + 1) & (TABLE_SIZE - 1);
  }

  return slot;
}

/** Compresses 8-bit palette indexes into GIF image data */
export function compressIndexes(pixels: Uint8Array): Buffer {
  let output = Buffer.allocUnsafe(Math.max(1024, pixels.length >> 2));
  let length = 0;

  let codeSize = 9;
  let nextCode = END_CODE + 1;
  let bits = 0;
  let bitCount = 0;
  let blockStart = 1;

  output[length++] = 8;
  output[length++] = 0;

  const writeByte = (byte: number) => {
    if (length + 3 > output.length) {
      output = Buffer.concat([output, Buffer.allocUnsafe(output.length)]);
    }

    output[length++] = byte;

    if (length - blockStart - 1 === 255) {
      output[blockStart] = 255;
      blockStart = length;
      output[length++] = 0;
    }
  };

  const writeCode = (code: number) => {
    bits |= code << bitCount;
    bitCount += codeSize;

    while (bitCount >= 8) {
      writeByte(bits & 255);
      bits >>>= 8;
      bitCount -= 8;
    }
  };

  nextGeneration();
  writeCode(CLEAR_CODE);

  let current = pixels[0];

  for (let i = 1; i < pixels.length; i++) {
    const key = (current << 8) | pixels[i];
    const slot = findSlot(key);
    const entry = dictionary[slot];

    if (entry >>> 12 === generation) {
      current = entry & 4095;
      continue;
    }

    writeCode(current);

    if (nextCode < MAX_CODES) {
      if (nextCode === 1 << codeSize) codeSize++;
      dictionaryKeys[slot] = key;
      dictionary[slot] = ((generation << 12) | nextCode) >>> 0;
      nextCode++;
    } else {
      writeCode(CLEAR_CODE);
      nextGeneration();
      codeSize = 9;
      nextCode = END_CODE + 1;
    }

    current = pixels[i];
  }

  writeCode(current);
  if (nextCode === 1 << codeSize && codeSize < 12) codeSize++;
  writeCode(END_CODE);
  if (bitCount > 0) writeByte(bits & 255);

  const blockLength = length - blockStart - 1;
  output[blockStart] = blockLength;
  if (blockLength > 0) output[length++] = 0;

  return output.subarray(0, length);
}

/** Builds a GIF that plays once, where each frame is drawn over the previous one */
export function encodeGif(
  width: number,
  height: number,
  palette: Uint8Array,
  frames: GifFrame[],
): Buffer {
  const header = Buffer.alloc(13);
  header.write("GIF89a", "latin1");
  header.writeUInt16LE(width, 6);
  header.writeUInt16LE(height, 8);
  header[10] = 0xf7;

  const colors = Buffer.alloc(768);
  colors.set(palette);

  const parts: Buffer[] = [header, colors];

  for (const frame of frames) {
    const descriptor = Buffer.from([
      0x21,
      0xf9,
      4,
      5,
      0,
      0,
      TRANSPARENT_INDEX,
      0,
      0x2c,
      ...Array<number>(9).fill(0),
    ]);
    descriptor.writeUInt16LE(frame.delay, 4);
    descriptor.writeUInt16LE(frame.x, 9);
    descriptor.writeUInt16LE(frame.y, 11);
    descriptor.writeUInt16LE(frame.width, 13);
    descriptor.writeUInt16LE(frame.height, 15);

    parts.push(descriptor, frame.data);
  }

  parts.push(Buffer.from([0x3b]));

  return Buffer.concat(parts);
}
