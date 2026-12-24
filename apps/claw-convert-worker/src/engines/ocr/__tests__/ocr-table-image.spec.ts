import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';

import { prepareTable } from '../ocr-table-image.utility';

const [WIDTH, HEIGHT] = [900, 600];
/** Stands for the words of a cell; as thick as large letters, too thick for a ruling. */
const WORD = { x: 100, y: 140, width: 120, height: 30 };
const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((at) => rm(at, { recursive: true, force: true })));
});

/** Solid blocks, as heavy as any letter gets. */
const BLOCK = 'v30h20v-30z';
/** An E: its strokes have the background between them, like every light letter on a dark fill. */
const LETTER = 'v30h20v-6h-14v-6h12v-6h-12v-6h14v-6z';
const STROKE = 'v30h8v-30z';

function table(words = '#000', header = '#fff', shape = BLOCK): string {
  const lines = [60, 240, 420, 540].map((y) => `M40 ${String(y)}H860`);
  const posts = [40, 450, 860].map((x) => `M${String(x)} 60V540`);
  const letters = [0, 32, 64, 96].map((x) => `M${String(WORD.x + x)} ${String(WORD.y)}${shape}`);
  return `<rect width="100%" height="100%" fill="#fff"/><rect x="40" y="60" width="820" height="180" fill="${header}"/><path d="${[...lines, ...posts].join('')}" stroke="#000" stroke-width="3" fill="none"/><path d="${letters.join('')}" fill="${words}"/>`;
}

function draw(body: string): Promise<Buffer> {
  const size = `width="${String(WIDTH)}" height="${String(HEIGHT)}"`;
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" ${size}>${body}</svg>`))
    .png()
    .toBuffer();
}

async function prepared(picture: Buffer): Promise<{
  darkest: (x: number, y: number, width: number, height: number) => Promise<number>;
  average: (x: number, y: number, width: number, height: number) => Promise<number>;
}> {
  const directory = await mkdtemp(path.join(tmpdir(), 'claw-ocr-table-'));
  directories.push(directory);
  const file = path.join(directory, 'page.png');
  await sharp(picture).toFile(file);
  await prepareTable(file);
  const look = async (left: number, top: number, width: number, height: number) => {
    const part = await sharp(file).extract({ left, top, width, height }).png().toBuffer();
    return (await sharp(part).stats()).channels[0];
  };
  return {
    darkest: async (...box) => (await look(...box))?.min ?? 0,
    average: async (...box) => (await look(...box))?.mean ?? 0,
  };
}

const word = [WORD.x - 10, WORD.y - 10, WORD.width + 20, WORD.height + 20] as const;

describe('a photographed table made ready for recognition', () => {
  it('loses its lines and keeps its words', async () => {
    const page = await prepared(await draw(table()));
    expect(await page.darkest(300, 50, 540, 20)).toBeGreaterThan(200);
    expect(await page.darkest(440, 80, 20, 440)).toBeGreaterThan(200);
    expect(await page.darkest(...word)).toBeLessThan(40);
  });

  it('gets even light where a shadow fell on it', async () => {
    const shadow =
      '<defs><linearGradient id="s"><stop stop-opacity="0"/><stop offset="1" stop-opacity="0.6"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#s)"/>';
    const page = await prepared(await draw(`${table()}${shadow}`));
    expect(await page.average(700, 280, 140, 120)).toBeGreaterThan(240);
    expect(await page.average(60, 280, 140, 120)).toBeGreaterThan(240);
    expect(await page.darkest(...word)).toBeLessThan(60);
  });

  it.each([
    ['heavy', BLOCK],
    ['light', LETTER],
    ['one stroke wide', STROKE],
  ])('has dark words on white where %s white ones were on a dark header', async (_, shape) => {
    const page = await prepared(await draw(table('#fff', '#1f3a5f', shape)));
    // Every letter, whatever its place in the patches the picture is looked at in.
    for (const x of [0, 32, 64, 96]) {
      expect(await page.darkest(WORD.x + x - 4, WORD.y, 28, WORD.height)).toBeLessThan(60);
    }
    expect(await page.average(480, 90, 340, 120)).toBeGreaterThan(230);
  });

  it.each([3, -5])('is level again when the photo was tilted by %d degrees', async (degrees) => {
    const tilted = await sharp(await draw(table()))
      .rotate(degrees, { background: '#6b5a48' })
      .blur(0.8)
      .jpeg()
      .toBuffer();
    const page = await prepared(tilted);
    // Level lines are found and removed; tilted ones would still cross the middle of the page.
    const { width, height } = await sharp(tilted).metadata();
    const middle = [Math.round(width / 2) + 40, Math.round(height / 2) - 60, 300, 160] as const;
    expect(await page.darkest(...middle)).toBeGreaterThan(200);
  });
});
