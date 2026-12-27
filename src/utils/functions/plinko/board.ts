import { PLINKO_BALLS } from "./game";
import { compressIndexes, encodeGif, GifFrame, TRANSPARENT_INDEX } from "./gif";
import { PLINKO_ROWS } from "./payouts";
import sharp = require("sharp");

const WIDTH = 800;
const HEIGHT = 600;
const CENTER = WIDTH / 2;

const PEG_SPACING = 58;
const ROW_HEIGHT = 37;
const FIRST_ROW_Y = 66;
const PEG_RADIUS = 6;
const BALL_RADIUS = 12;

const SLOT_WIDTH = 52;
const SLOT_HEIGHT = 50;
const SLOT_TOP = 510;
const SLOT_LIP = 6;
const SLOT_CORNER = 10;
const GLOW_SIZE = 116;

const COUNT_TOP = 566;
const COUNT_HEIGHT = 26;

const FRAME_DELAY = 3;
const FINAL_DELAY = 500;
const FALL_FRAMES = 7;
const BOUNCE_FRAMES = 6;
const LANDING_FRAMES = 12;
const PEG_FLASH_FRAMES = 9;
const PEG_FLASH_STEP = 3;
const BALL_STAGGER_FRAMES = 8;
const FAST_STAGGER_FRAMES = 4;
const FAST_STAGGER_BALLS = 10;
const PULSE_FRAMES = 14;
const SLOT_PRESS = [5, 9, 10, 8, 5, 2, 0, -2, -2, -1, 0];

const BACKGROUND = "#15161e";
const PEG_COLOR = "#c9cce0";
const FONT_FAMILY = "Inter, sans-serif";

const BALL_COLORS = [
  { light: "#ffd3e6", main: "#ff5fa8", dark: "#c4246f" },
  { light: "#d6f0ff", main: "#45b6ff", dark: "#1a6fb5" },
  { light: "#dcffe6", main: "#55dd88", dark: "#1f8f4d" },
  { light: "#ece4ff", main: "#a98bff", dark: "#6644c4" },
  { light: "#fff3cc", main: "#ffd44d", dark: "#b88a12" },
];

const LOSS_COLOR = { face: "#34384e", lip: "#232636", text: "#a9aecb" };
const WIN_COLORS = [
  { face: "#ffd24a", lip: "#b98a1f", text: "#3a2600" },
  { face: "#ffad33", lip: "#b8711a", text: "#3b1f00" },
  { face: "#ff8636", lip: "#b04f14", text: "#3b1500" },
  { face: "#ff5f45", lip: "#a8321c", text: "#ffffff" },
  { face: "#ff3b5c", lip: "#a81535", text: "#ffffff" },
];

export interface PlinkoRender {
  animation: Buffer;
  still: Buffer;
  duration: number;
}

interface Sprite {
  width: number;
  height: number;
  data: Buffer;
}

interface Layer {
  sprite: Sprite;
  x: number;
  y: number;
  alpha: number;
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Board {
  pixels: Buffer;
  palette: Uint8Array;
  paletteLookup: Int16Array;
  indexes: Uint8Array;
  firstFrame: Buffer;
  preview: Buffer;
  slots: { button: Sprite; winner: Sprite; glow: Sprite }[];
}

type BoardArt = Pick<Board, "pixels" | "slots">;

interface BallSprites {
  ball: Sprite;
  trail: Sprite;
  flash: Sprite;
  litPeg: Sprite;
}

interface SharedSprites {
  balls: BallSprites[];
  /** Labels for the number of balls in a slot, starting from one */
  counts: Sprite[];
  slotEraser: Sprite;
  slotShade: Sprite;
}

const boards = new Map<string, Promise<Board>>();
let sharedSprites: Promise<SharedSprites>;

function svg(width: number, height: number, content: string) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${content}</svg>`,
  );
}

async function createSprite(width: number, height: number, content: string): Promise<Sprite> {
  const data = await sharp(svg(width, height, content))
    .ensureAlpha()
    .raw()
    .toBuffer();

  return { width, height, data };
}

function radialGlow(size: number, color: string, opacity: number) {
  return createSprite(
    size,
    size,
    `<defs><radialGradient id="g"><stop offset="0" stop-color="${color}" stop-opacity="${opacity}"/><stop offset="0.45" stop-color="${color}" stop-opacity="${opacity * 0.35}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient></defs><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="url(#g)"/>`,
  );
}

async function createBallSprites(color: (typeof BALL_COLORS)[number]): Promise<BallSprites> {
  const ballSize = BALL_RADIUS * 2 + 2;
  const ballCenter = ballSize / 2;

  const [ball, trail, flash, litPeg] = await Promise.all([
    createSprite(
      ballSize,
      ballSize,
      `<defs><radialGradient id="b" cx="0.36" cy="0.3" r="0.75"><stop offset="0" stop-color="${color.light}"/><stop offset="0.35" stop-color="${color.main}"/><stop offset="1" stop-color="${color.dark}"/></radialGradient></defs><circle cx="${ballCenter}" cy="${ballCenter}" r="${BALL_RADIUS}" fill="url(#b)"/>`,
    ),
    createSprite(
      ballSize,
      ballSize,
      `<circle cx="${ballCenter}" cy="${ballCenter}" r="${BALL_RADIUS - 3}" fill="${color.main}"/>`,
    ),
    radialGlow(46, color.main, 0.9),
    createSprite(
      PEG_RADIUS * 2 + 4,
      PEG_RADIUS * 2 + 4,
      `<circle cx="${PEG_RADIUS + 2}" cy="${PEG_RADIUS + 2}" r="${PEG_RADIUS + 1}" fill="${color.main}"/>`,
    ),
  ]);

  return { ball, trail, flash, litPeg };
}

function getSharedSprites() {
  sharedSprites ??= (async () => {
    const [balls, counts, slotEraser, slotShade] = await Promise.all([
      Promise.all(BALL_COLORS.map(createBallSprites)),
      Promise.all(
        Array.from({ length: Math.max(...PLINKO_BALLS) }, (_, i) =>
          createSprite(
            SLOT_WIDTH,
            COUNT_HEIGHT,
            `<text x="${SLOT_WIDTH / 2}" y="20" font-size="20" font-weight="800" font-family="${FONT_FAMILY}" fill="#ffffff" text-anchor="middle">x${i + 1}</text>`,
          ),
        ),
      ),
      createSprite(
        SLOT_WIDTH,
        SLOT_HEIGHT,
        `<rect width="100%" height="100%" fill="${BACKGROUND}"/>`,
      ),
      createSprite(
        SLOT_WIDTH,
        SLOT_HEIGHT,
        `<rect width="100%" height="100%" rx="${SLOT_CORNER}" fill="${BACKGROUND}"/>`,
      ),
    ]);

    return { balls, counts, slotEraser, slotShade };
  })();

  return sharedSprites;
}

function slotX(slot: number) {
  return CENTER + (slot - PLINKO_ROWS / 2) * PEG_SPACING;
}

function pegPosition(row: number, column: number) {
  return {
    x: CENTER + (column - (row + 2) / 2) * PEG_SPACING,
    y: FIRST_ROW_Y + row * ROW_HEIGHT,
  };
}

function slotColors(multipliers: number[]) {
  const wins = [...new Set(multipliers.filter((i) => i >= 1))].sort((a, b) => a - b);

  return multipliers.map((multiplier) => {
    if (multiplier < 1) return LOSS_COLOR;

    const position = wins.length === 1 ? 1 : wins.indexOf(multiplier) / (wins.length - 1);

    return WIN_COLORS[Math.round(position * (WIN_COLORS.length - 1))];
  });
}

function slotButton(
  multiplier: number,
  colors: (typeof WIN_COLORS)[number],
  offsetX: number,
  offsetY: number,
  outlined = false,
) {
  return (
    `<rect x="${offsetX}" y="${offsetY + SLOT_LIP}" width="${SLOT_WIDTH}" height="${SLOT_HEIGHT - SLOT_LIP}" rx="${SLOT_CORNER}" fill="${colors.lip}"/>` +
    `<rect x="${offsetX}" y="${offsetY}" width="${SLOT_WIDTH}" height="${SLOT_HEIGHT - SLOT_LIP}" rx="${SLOT_CORNER}" fill="${colors.face}"/>` +
    (outlined
      ? `<rect x="${offsetX + 1.5}" y="${offsetY + 1.5}" width="${SLOT_WIDTH - 3}" height="${SLOT_HEIGHT - 3}" rx="${SLOT_CORNER - 1}" fill="none" stroke="#ffffff" stroke-width="3"/>`
      : "") +
    `<text x="${offsetX + SLOT_WIDTH / 2}" y="${offsetY + 30}" font-size="23" font-weight="800" font-family="${FONT_FAMILY}" fill="${colors.text}" text-anchor="middle">${multiplier}</text>`
  );
}

async function createBoardArt(multipliers: number[]): Promise<BoardArt> {
  const colors = slotColors(multipliers);

  let content = `<rect width="100%" height="100%" fill="${BACKGROUND}"/>`;

  for (let row = 0; row < PLINKO_ROWS; row++) {
    for (let column = 0; column < row + 3; column++) {
      const { x, y } = pegPosition(row, column);

      content += `<circle cx="${x}" cy="${y}" r="${PEG_RADIUS}" fill="${PEG_COLOR}"/>`;
    }
  }

  multipliers.forEach((multiplier, slot) => {
    content += slotButton(multiplier, colors[slot], slotX(slot) - SLOT_WIDTH / 2, SLOT_TOP);
  });

  const [pixels, slots] = await Promise.all([
    sharp(svg(WIDTH, HEIGHT, content))
      .removeAlpha()
      .raw()
      .toBuffer(),
    Promise.all(
      multipliers.map(async (multiplier, slot) => {
        const [button, winner, glow] = await Promise.all([
          createSprite(SLOT_WIDTH, SLOT_HEIGHT, slotButton(multiplier, colors[slot], 0, 0)),
          createSprite(SLOT_WIDTH, SLOT_HEIGHT, slotButton(multiplier, colors[slot], 0, 0, true)),
          radialGlow(
            GLOW_SIZE,
            multiplier < 1 ? "#8d94bd" : colors[slot].face,
            multiplier < 1 ? 0.3 : 0.9,
          ),
        ]);

        return { button, winner, glow };
      }),
    ),
  ]);

  return { pixels, slots };
}

/** Finds a palette that covers the board, the ball's effects and every slot's landing */
async function createPalette(art: BoardArt, sprites: SharedSprites): Promise<Uint8Array> {
  const counts = new Map<number, number>();

  const countColors = (pixels: Buffer) => {
    for (let i = 0; i < pixels.length; i += 3) {
      const color = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];

      counts.set(color, (counts.get(color) ?? 0) + 1);
    }
  };

  countColors(art.pixels);

  for (let slot = 0; slot <= PLINKO_ROWS; slot++) {
    const path = Array.from({ length: PLINKO_ROWS }, (_, row) => row < slot);
    const timeline = createTimeline(art, sprites, [path], () => 0.5, slot);

    const falling = timeline[10 + slot * 5];
    countColors(drawArea(art, combineAreas(changedAreas([], falling)), falling));

    const slotArea = { left: 0, top: SLOT_TOP - GLOW_SIZE / 2, right: WIDTH, bottom: HEIGHT };

    for (const index of [timeline.length - 8, timeline.length - 1]) {
      countColors(drawArea(art, slotArea, timeline[index]));
    }
  }

  // Quantizing one small image of weighted colors avoids holding every sampled frame in memory
  const samples = [...counts].flatMap(([color, count]) =>
    Array.from({ length: Math.ceil(Math.sqrt(count)) }, () => color),
  );
  const width = 256;
  const height = Math.ceil(samples.length / width);
  const pixels = Buffer.alloc(width * height * 3);

  for (let i = 0; i < width * height; i++) {
    pixels.writeUIntBE(samples[i % samples.length], i * 3, 3);
  }

  const quantized = await sharp(pixels, { raw: { width, height, channels: 3 } })
    .png({ palette: true, colours: TRANSPARENT_INDEX, dither: 0 })
    .toBuffer();

  const result = await sharp(quantized).removeAlpha().raw().toBuffer();
  const colors = new Set<number>();

  for (let i = 0; i < result.length; i += 3) colors.add(result.readUIntBE(i, 3));

  return new Uint8Array(
    [...colors]
      .slice(0, TRANSPARENT_INDEX)
      .flatMap((color) => [color >> 16, (color >> 8) & 255, color & 255]),
  );
}

function findPaletteIndex(board: Pick<Board, "palette" | "paletteLookup">, color: number) {
  const red = color >> 16;
  const green = (color >> 8) & 255;
  const blue = color & 255;

  const key = ((red >> 2) << 12) | ((green >> 2) << 6) | (blue >> 2);
  const cached = board.paletteLookup[key];

  if (cached !== -1) return cached;

  let closest = 0;
  let closestDistance = Infinity;

  for (let i = 0; i < board.palette.length; i += 3) {
    const distance =
      (board.palette[i] - (red & 252) - 2) ** 2 +
      (board.palette[i + 1] - (green & 252) - 2) ** 2 +
      (board.palette[i + 2] - (blue & 252) - 2) ** 2;

    if (distance < closestDistance) {
      closestDistance = distance;
      closest = i / 3;
    }
  }

  board.paletteLookup[key] = closest;

  return closest;
}

async function createBoard(multipliers: number[]): Promise<Board> {
  const [art, sprites] = await Promise.all([createBoardArt(multipliers), getSharedSprites()]);

  const palette = await createPalette(art, sprites);
  const paletteLookup = new Int16Array(1 << 18).fill(-1);
  const indexes = new Uint8Array(WIDTH * HEIGHT);

  for (let i = 0; i < indexes.length; i++) {
    const color = (art.pixels[i * 3] << 16) | (art.pixels[i * 3 + 1] << 8) | art.pixels[i * 3 + 2];

    indexes[i] = findPaletteIndex({ palette, paletteLookup }, color);
  }

  return {
    ...art,
    palette,
    paletteLookup,
    indexes,
    firstFrame: compressIndexes(indexes),
    preview: await renderStill(art),
  };
}

function getBoard(multipliers: number[]) {
  const key = multipliers.join();
  let board = boards.get(key);

  if (!board) {
    board = createBoard(multipliers).catch((error) => {
      boards.delete(key);
      throw error;
    });
    boards.set(key, board);
  }

  return board;
}

function centered(sprite: Sprite, x: number, y: number, alpha = 1): Layer {
  return {
    sprite,
    x: Math.round(x - sprite.width / 2),
    y: Math.round(y - sprite.height / 2),
    alpha,
  };
}

function createBallPositions(path: boolean[], random: () => number) {
  const contactOffset = PEG_RADIUS + BALL_RADIUS;
  const positions: { x: number; y: number; hitRow?: number }[] = [];

  let x = CENTER;
  let y = FIRST_ROW_Y - contactOffset;

  for (let i = 0; i <= FALL_FRAMES; i++) {
    const time = i / FALL_FRAMES;

    positions.push({ x, y: 18 + (y - 18) * time ** 2, hitRow: i === FALL_FRAMES ? 0 : undefined });
  }

  path.forEach((right, row) => {
    const last = row === path.length - 1;
    const targetX = x + (right ? PEG_SPACING / 2 : -PEG_SPACING / 2);
    const targetY = last ? SLOT_TOP + SLOT_HEIGHT / 2 : y + ROW_HEIGHT;
    const hop = 9 + random() * 6;

    for (let i = 1; i <= BOUNCE_FRAMES; i++) {
      const time = i / BOUNCE_FRAMES;

      positions.push({
        x: x + (targetX - x) * time,
        y: y + (targetY - y) * time ** 2 - hop * 4 * time * (1 - time),
        hitRow: i === BOUNCE_FRAMES && !last ? row + 1 : undefined,
      });
    }

    x = targetX;
    y = targetY;
  });

  return positions;
}

/** Glow of a slot that was landed on while other balls are still falling */
function pulseAlpha(age: number) {
  if (age < 0 || age >= PULSE_FRAMES) return 0;

  return Math.min(1, (age + 1) / 3) * (1 - age / PULSE_FRAMES);
}

/**
 * Lists the layers drawn over the empty board in each frame.
 *
 * Slots pulse as each ball lands, then the other slots dim once the last ball has landed. Drops of
 * several balls also count the balls in each slot.
 */
function createTimeline(
  art: BoardArt,
  sprites: SharedSprites,
  paths: boolean[][],
  random: () => number,
  firstColor = 0,
): Layer[][] {
  const stagger = paths.length > FAST_STAGGER_BALLS ? FAST_STAGGER_FRAMES : BALL_STAGGER_FRAMES;

  const balls = paths.map((path, i) => {
    const positions = createBallPositions(path, random);
    const start = i * stagger;

    return {
      art: sprites.balls[(firstColor + i) % sprites.balls.length],
      path,
      positions,
      start,
      landing: start + positions.length,
      slot: path.filter(Boolean).length,
    };
  });

  const lastLanding = balls.at(-1).landing;
  const winners = new Set(balls.map((ball) => ball.slot));

  const hits = new Map<string, { x: number; y: number; frame: number; art: BallSprites }>();
  const timeline: Layer[][] = [];

  for (let frame = 0; frame < lastLanding + LANDING_FRAMES; frame++) {
    const finished = frame >= lastLanding;
    const progress = finished ? Math.min(1, (frame - lastLanding + 1) / 7) : 0;

    const pegs: Layer[] = [];
    const falling: Layer[] = [];
    const glows: Layer[] = [];
    const slots: Layer[] = [];

    const landings = new Map<number, number>();
    const counts = new Map<number, number>();
    const visibleSlots = new Set<number>();

    for (const { art: ballArt, path, positions, start, landing, slot } of balls) {
      const position = positions[frame - start];

      if (frame >= landing) {
        landings.set(slot, frame - landing);
        counts.set(slot, (counts.get(slot) ?? 0) + 1);
      }

      if (!position) continue;

      if (position.hitRow !== undefined) {
        const column = path.slice(0, position.hitRow).filter(Boolean).length + 1;

        hits.set(`${position.hitRow}:${column}`, {
          ...pegPosition(position.hitRow, column),
          frame,
          art: ballArt,
        });
      }

      for (let age = 4; age >= 1; age--) {
        const previous = positions[frame - start - age];

        if (previous) {
          falling.push(centered(ballArt.trail, previous.x, previous.y, 0.4 - age * 0.08));
        }
      }

      falling.push(centered(ballArt.ball, position.x, position.y));

      if (position.y + BALL_RADIUS >= SLOT_TOP) visibleSlots.add(slot);
    }

    for (const hit of hits.values()) {
      const age = frame - hit.frame;
      // Fading every few frames avoids encoding the whole glow again in each one
      const flash = 1 - (age - (age % PEG_FLASH_STEP)) / PEG_FLASH_FRAMES;

      if (flash > 0) pegs.push(centered(hit.art.flash, hit.x, hit.y, flash));
      pegs.push(centered(hit.art.litPeg, hit.x, hit.y));
    }

    for (const [slot, age] of landings) {
      const alpha = Math.max(progress, pulseAlpha(age));

      if (alpha === 0) continue;

      const x = slotX(slot);

      pegs.push({ sprite: sprites.slotEraser, x: x - SLOT_WIDTH / 2, y: SLOT_TOP, alpha: 1 });
      glows.push(centered(art.slots[slot].glow, x, SLOT_TOP + SLOT_HEIGHT / 2, alpha));

      for (const neighbour of [slot - 1, slot, slot + 1]) visibleSlots.add(neighbour);
    }

    art.slots.forEach(({ button, winner }, slot) => {
      if (!finished && !visibleSlots.has(slot)) return;

      const x = slotX(slot) - SLOT_WIDTH / 2;
      const isWinner = finished && winners.has(slot);
      const offset = SLOT_PRESS[landings.get(slot)] ?? 0;

      slots.push({ sprite: isWinner ? winner : button, x, y: SLOT_TOP + offset, alpha: 1 });

      if (finished && !isWinner) {
        slots.push({ sprite: sprites.slotShade, x, y: SLOT_TOP, alpha: progress * 0.62 });
      }
    });

    if (balls.length > 1) {
      for (const [slot, count] of counts) {
        slots.push({
          sprite: sprites.counts[count - 1],
          x: slotX(slot) - SLOT_WIDTH / 2,
          y: COUNT_TOP,
          alpha: 1,
        });
      }
    }

    timeline.push([...pegs, ...glows, ...falling, ...slots]);
  }

  return timeline;
}

function drawLayer(pixels: Buffer, area: Rect, { sprite, x, y, alpha }: Layer) {
  const areaWidth = area.right - area.left;

  const left = Math.max(area.left, x);
  const right = Math.min(area.right, x + sprite.width);
  const top = Math.max(area.top, y);
  const bottom = Math.min(area.bottom, y + sprite.height);

  for (let row = top; row < bottom; row++) {
    let source = ((row - y) * sprite.width + left - x) * 4;
    let target = ((row - area.top) * areaWidth + left - area.left) * 3;

    for (let column = left; column < right; column++, source += 4, target += 3) {
      const opacity = (sprite.data[source + 3] / 255) * alpha;

      if (opacity === 0) continue;

      for (let channel = 0; channel < 3; channel++) {
        const current = pixels[target + channel];

        pixels[target + channel] = Math.round(
          current + (sprite.data[source + channel] - current) * opacity,
        );
      }
    }
  }
}

function combineAreas(areas: Rect[]): Rect {
  return {
    left: Math.min(...areas.map((i) => i.left)),
    top: Math.min(...areas.map((i) => i.top)),
    right: Math.max(...areas.map((i) => i.right)),
    bottom: Math.max(...areas.map((i) => i.bottom)),
  };
}

function overlaps(a: Rect, b: Rect) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** Lists the separate areas that differ between two frames, merging any that overlap */
function changedAreas(previous: Layer[], next: Layer[]): Rect[] {
  const isSame = (a: Layer) => (b: Layer) =>
    a.sprite === b.sprite && a.x === b.x && a.y === b.y && a.alpha === b.alpha;

  const changed = [
    ...previous.filter((layer) => !next.some(isSame(layer))),
    ...next.filter((layer) => !previous.some(isSame(layer))),
  ];

  if (changed.length === 0) return [{ left: 0, top: 0, right: 1, bottom: 1 }];

  const areas: Rect[] = [];

  for (const { sprite, x, y } of changed) {
    let area: Rect = {
      left: Math.max(0, x),
      top: Math.max(0, y),
      right: Math.min(WIDTH, x + sprite.width),
      bottom: Math.min(HEIGHT, y + sprite.height),
    };

    let overlap = areas.findIndex((i) => overlaps(area, i));

    while (overlap !== -1) {
      area = combineAreas([area, ...areas.splice(overlap, 1)]);
      overlap = areas.findIndex((i) => overlaps(area, i));
    }

    areas.push(area);
  }

  return areas;
}

function drawArea(art: BoardArt, area: Rect, layers: Layer[]): Buffer {
  const width = area.right - area.left;
  const height = area.bottom - area.top;
  const pixels = Buffer.allocUnsafe(width * height * 3);

  for (let row = 0; row < height; row++) {
    const start = ((area.top + row) * WIDTH + area.left) * 3;

    art.pixels.copy(pixels, row * width * 3, start, start + width * 3);
  }

  for (const layer of layers) drawLayer(pixels, area, layer);

  return pixels;
}

/** Encodes the pixels that differ from the canvas, and updates the canvas to match */
function renderPatch(
  board: Board,
  canvas: Uint8Array,
  areas: Rect[],
  layers: Layer[],
  delay: number,
): GifFrame {
  const bounds = combineAreas(areas);
  const width = bounds.right - bounds.left;
  const height = bounds.bottom - bounds.top;

  const indexes = new Uint8Array(width * height).fill(TRANSPARENT_INDEX);

  for (const area of areas) {
    const pixels = drawArea(board, area, layers);
    let source = 0;

    for (let y = area.top; y < area.bottom; y++) {
      let target = (y - bounds.top) * width + area.left - bounds.left;
      let position = y * WIDTH + area.left;

      for (let x = area.left; x < area.right; x++, source += 3, target++, position++) {
        const color = (pixels[source] << 16) | (pixels[source + 1] << 8) | pixels[source + 2];
        const index = findPaletteIndex(board, color);

        if (index === canvas[position]) continue;

        canvas[position] = index;
        indexes[target] = index;
      }
    }
  }

  return { x: bounds.left, y: bounds.top, width, height, delay, data: compressIndexes(indexes) };
}

function renderStill(art: BoardArt, layers: Layer[] = []): Promise<Buffer> {
  const pixels = drawArea(art, { left: 0, top: 0, right: WIDTH, bottom: HEIGHT }, layers);

  return sharp(pixels, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } })
    .png()
    .toBuffer();
}

/** Returns a PNG of the board before a ball is dropped */
export async function renderPlinkoPreview(multipliers: number[]): Promise<Buffer> {
  return (await getBoard(multipliers)).preview;
}

/**
 * Renders balls dropping one after another as a GIF that plays once, with a PNG still of its final frame.
 *
 * @param paths one path per ball, with an entry per row that is true when the ball bounces right
 * @param multipliers payout of each slot from left to right
 */
export async function renderPlinko(
  paths: boolean[][],
  multipliers: number[],
  random: () => number = Math.random,
): Promise<PlinkoRender> {
  if (paths.length === 0) throw new Error("at least one path is required");
  if (paths.length > Math.max(...PLINKO_BALLS)) throw new Error("too many paths");
  if (paths.some((path) => path.length !== PLINKO_ROWS)) {
    throw new Error(`path must have ${PLINKO_ROWS} rows`);
  }
  if (multipliers.length !== PLINKO_ROWS + 1) {
    throw new Error(`multipliers must have ${PLINKO_ROWS + 1} slots`);
  }

  const [board, sprites] = await Promise.all([getBoard(multipliers), getSharedSprites()]);

  const timeline = createTimeline(board, sprites, paths, random);
  const frames: GifFrame[] = [
    { x: 0, y: 0, width: WIDTH, height: HEIGHT, delay: FRAME_DELAY, data: board.firstFrame },
  ];

  const canvas = board.indexes.slice();
  let previous: Layer[] = [];

  timeline.forEach((layers, index) => {
    const delay = index === timeline.length - 1 ? FINAL_DELAY : FRAME_DELAY;

    frames.push(renderPatch(board, canvas, changedAreas(previous, layers), layers, delay));
    previous = layers;
  });

  return {
    animation: encodeGif(WIDTH, HEIGHT, board.palette, frames),
    still: await renderStill(board, timeline.at(-1)),
    duration: (frames.length - 1) * FRAME_DELAY * 10,
  };
}
