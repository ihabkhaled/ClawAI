#!/usr/bin/env node
/**
 * Regenerates every brand raster: the small marks from `brand/claw-icon-source.png`,
 * the home hero from `brand/claw-mark-source.png`.
 *
 * Run after replacing either one:
 *
 *   node brand/generate-brand-assets.mjs
 *
 * Written as a script rather than done by hand because there are six output
 * sizes across three directories. Hand-cropping them means the next person who
 * needs a new size guesses at the crop, and the set drifts.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = resolve(ROOT, 'brand/claw-mark-source.png');

/**
 * The small brand mark: the coding agent's icon art without its code badge.
 * It is already a face crop with its own rounded rim, so it is only resized.
 */
const ICON_SOURCE = resolve(ROOT, 'brand/claw-icon-source.png');

/** The full cat with the laptop, used only for the large home hero. */
const HERO_BADGE = { left: 126, top: 104, width: 776, height: 776 };

/**
 * Safe-zone inset for the maskable PWA icon.
 *
 * Android and friends crop a maskable icon to a circle or squircle of their
 * choosing. A circular mask keeps only the safe circle, radius 40% of the
 * canvas, so the badge is scaled into a square inscribed in it: at 0.8 the
 * gold rim's rounded corners fell outside the circle and got clipped.
 */
const MASKABLE_SAFE_ZONE = 0.62;

// Sampled from the artwork's own background, so padded canvases and the PWA
// splash blend into the mark instead of framing it.
const BACKDROP = { r: 6, g: 10, b: 26, alpha: 1 };

function mark() {
  return sharp(ICON_SOURCE);
}

function hero() {
  return sharp(SOURCE).extract(HERO_BADGE);
}

async function writePng(pipeline, size, outPath) {
  const target = resolve(ROOT, outPath);
  await mkdir(dirname(target), { recursive: true });
  // compressionLevel 9 + palette where it helps: these ship on every page load,
  // and the 1.5 MB source would be an absurd favicon.
  const buffer = await pipeline
    .resize(size, size, { fit: 'cover', kernel: 'lanczos3' })
    .png({ compressionLevel: 9, effort: 10 })
    .toBuffer();
  await writeFile(target, buffer);
  return { outPath, size, bytes: buffer.length };
}

/**
 * Builds a multi-resolution .ico containing PNG-encoded frames.
 *
 * sharp cannot write ICO, and the format is simple enough to assemble
 * directly: a 6-byte header, one 16-byte directory entry per frame, then the
 * frames themselves. PNG-compressed frames inside an ICO are understood by
 * every browser in use.
 */
async function writeIco(sizes, outPath) {
  const frames = await Promise.all(
    sizes.map(async (size) => ({
      size,
      data: await mark()
        .resize(size, size, { fit: 'cover', kernel: 'lanczos3' })
        .png({ compressionLevel: 9, effort: 10 })
        .toBuffer(),
    })),
  );

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // 1 = icon
  header.writeUInt16LE(frames.length, 4);

  const DIRECTORY_ENTRY_BYTES = 16;
  let offset = header.length + frames.length * DIRECTORY_ENTRY_BYTES;

  const entries = frames.map((frame) => {
    const entry = Buffer.alloc(DIRECTORY_ENTRY_BYTES);
    // 256px is encoded as 0 in this field — it is a single byte.
    entry.writeUInt8(frame.size >= 256 ? 0 : frame.size, 0);
    entry.writeUInt8(frame.size >= 256 ? 0 : frame.size, 1);
    entry.writeUInt8(0, 2); // palette size (0 = truecolour)
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(frame.data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += frame.data.length;
    return entry;
  });

  const ico = Buffer.concat([header, ...entries, ...frames.map((f) => f.data)]);
  const target = resolve(ROOT, outPath);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, ico);
  return { outPath, size: sizes.join('+'), bytes: ico.length };
}

async function writeMaskable(size, outPath) {
  const inner = Math.round(size * MASKABLE_SAFE_ZONE);
  const pad = Math.round((size - inner) / 2);
  const resized = await mark()
    .resize(inner, inner, { fit: 'cover', kernel: 'lanczos3' })
    .toBuffer();

  const buffer = await sharp({
    create: { width: size, height: size, channels: 4, background: BACKDROP },
  })
    .composite([{ input: resized, top: pad, left: pad }])
    .png({ compressionLevel: 9, effort: 10 })
    .toBuffer();

  const target = resolve(ROOT, outPath);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, buffer);
  return { outPath, size, bytes: buffer.length };
}

const results = [];

// Browser tab, three resolutions in one file.
results.push(await writeIco([16, 32, 48], 'src/app/favicon.ico'));

// Modern browsers and the PWA "any" purpose icon.
results.push(await writePng(mark(), 192, 'src/app/icon.png'));

// iOS home screen, exact size. Flattened: iOS paints transparent corners black.
results.push(
  await writePng(mark().flatten({ background: BACKDROP }), 180, 'src/app/apple-icon.png'),
);

// Android adaptive icon, inset for the OS mask.
results.push(await writeMaskable(512, 'public/icon-maskable.png'));

// BrandMark: side menu, sign-in screens, marketing header and footer. 128 covers retina.
results.push(await writePng(mark(), 128, 'public/claw-logo.png'));

// Home hero. Rendered at 250px, so 500 covers 2x displays.
results.push(await writePng(hero(), 500, 'public/claw-hero.png'));

for (const { outPath, size, bytes } of results) {
  console.log(`${outPath.padEnd(30)} ${String(size).padEnd(8)} ${(bytes / 1024).toFixed(1)} KB`);
}
