import sharp, { type Sharp } from 'sharp';

import {
  INK_THRESHOLD,
  LINE,
  RULE_BLUR_PX,
  RULE_MAX_THICKNESS_PX,
  RULE_MIN_LENGTH_PX,
  RULE_MIN_WIDTH_SHARE,
  RULED,
  TABLE_MAX_WIDTH_PX,
  TILT,
  WHITE,
} from './ocr.constants';
import { cleanPaper } from './ocr-light.utility';
import type { OcrAxis, OcrGrayPicture, OcrWord } from './ocr.types';

async function readGray(input: Sharp, width: number): Promise<OcrGrayPicture> {
  const { data, info } = await input
    .grayscale()
    .resize({ width, withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

function pictureOf({ data, width, height }: OcrGrayPicture): Sharp {
  return sharp(data, { raw: { width, height, channels: 1 } });
}

function inkOf({ data }: OcrGrayPicture, below: number = INK_THRESHOLD): Uint8Array {
  return Uint8Array.from(data, (value) => (value < below ? 1 : 0));
}

/** How sharply the ink falls into rows when the page is turned by this angle. */
function rowSharpness(points: readonly [number, number][], angle: number, size: number): number {
  const [sine, cosine] = [Math.sin(angle), Math.cos(angle)];
  const rows = new Map<number, number>();
  for (const [x, y] of points) {
    const row = Math.round(y * cosine + x * sine + size);
    rows.set(row, (rows.get(row) ?? 0) + 1);
  }
  let sum = 0;
  for (const count of rows.values()) {
    sum += count * count;
  }
  return sum;
}

/** Degrees to turn the picture so its lines run level; 0 when they do already. */
async function tiltOf(picture: OcrGrayPicture): Promise<number> {
  const small = await readGray(pictureOf(picture), TILT.WIDTH_PX);
  const ink = inkOf(small);
  const points: [number, number][] = [];
  for (let index = 0; index < ink.length; index += 1) {
    if (ink.at(index) === 1) {
      points.push([index % small.width, Math.floor(index / small.width)]);
    }
  }
  const best = (from: number, to: number, step: number): number => {
    let chosen = 0;
    let top = -1;
    for (let degrees = from; degrees <= to; degrees += step) {
      const sharpness = rowSharpness(points, (degrees * Math.PI) / 180, small.width);
      if (sharpness > top) {
        [chosen, top] = [degrees, sharpness];
      }
    }
    return chosen;
  };
  const rough = best(-TILT.MAX_DEGREES, TILT.MAX_DEGREES, TILT.ROUGH_STEP);
  const fine = best(rough - TILT.ROUGH_STEP, rough + TILT.ROUGH_STEP, TILT.FINE_STEP);
  return Math.abs(fine) < TILT.MIN_DEGREES ? 0 : fine;
}

/** Marks runs of ink along one axis that are long, and those that are thin too: rulings, not fills. */
function markRules(ink: Uint8Array, long: Buffer, thin: Buffer, axis: OcrAxis): void {
  const { lines, length, minRun, along, across } = axis;
  const isThin = (index: number): boolean => {
    let thickness = 1;
    for (const step of [-across, across]) {
      let next = index + step;
      while (next >= 0 && ink.at(next) === 1 && thickness <= RULE_MAX_THICKNESS_PX) {
        thickness += 1;
        next += step;
      }
    }
    return thickness <= RULE_MAX_THICKNESS_PX;
  };
  for (let line = 0; line < lines; line += 1) {
    let start = 0;
    for (let position = 0; position <= length; position += 1) {
      if (position < length && ink.at(line * across + position * along) === 1) {
        continue;
      }
      if (position - start >= minRun) {
        for (let run = start; run < position; run += 1) {
          const index = line * across + run * along;
          long.writeUInt8(1, index);
          if (isThin(index)) {
            thin.writeUInt8(1, index);
          }
        }
      }
      start = position + 1;
    }
  }
}

/** Whether a thin stretch of the same ruling lies next to this pixel, through ink only. */
function nearThin(ink: Uint8Array, thin: Uint8Array, index: number, step: number): boolean {
  return [-step, step].some((direction) => {
    for (let reach = 1; reach <= RULE_MAX_THICKNESS_PX; reach += 1) {
      const next = index + reach * direction;
      if (next < 0 || ink.at(next) !== 1) {
        return false;
      }
      if (thin.at(next) === 1) {
        return true;
      }
    }
    return false;
  });
}

/** Whitens table rulings, their crossings and their blurred edges. */
function removeRulings(picture: OcrGrayPicture, below: number = INK_THRESHOLD): void {
  const { data, width, height } = picture;
  const ink = inkOf(picture, below);
  const [longAcross, thinAcross] = [Buffer.alloc(ink.length), Buffer.alloc(ink.length)];
  const [longDown, thinDown] = [Buffer.alloc(ink.length), Buffer.alloc(ink.length)];
  const minAcross = Math.max(RULE_MIN_LENGTH_PX, Math.round(width * RULE_MIN_WIDTH_SHARE));
  markRules(ink, longAcross, thinAcross, {
    lines: height,
    length: width,
    minRun: minAcross,
    along: 1,
    across: width,
  });
  markRules(ink, longDown, thinDown, {
    lines: width,
    length: height,
    minRun: RULE_MIN_LENGTH_PX,
    along: width,
    across: 1,
  });
  const isRule = (index: number): boolean =>
    thinAcross.at(index) === 1 ||
    thinDown.at(index) === 1 ||
    (longAcross.at(index) === 1 &&
      longDown.at(index) === 1 &&
      nearThin(ink, thinAcross, index, 1) &&
      nearThin(ink, thinDown, index, width));
  for (let index = 0; index < ink.length; index += 1) {
    if (!isRule(index)) {
      continue;
    }
    data.writeUInt8(thinDown.at(index) === 1 ? RULED : WHITE, index);
    for (let blur = 1; blur <= RULE_BLUR_PX; blur += 1) {
      for (const next of [index - blur, index + blur, index - blur * width, index + blur * width]) {
        if (next >= 0 && next < ink.length && data.at(next) !== RULED) {
          data.writeUInt8(WHITE, next);
        }
      }
    }
  }
}

/**
 * Gets a photographed table ready for recognition: even light, dark ink on white, level rows and no
 * ruling lines, so the cells are read instead of the borders.
 */
export async function prepareTable(file: string): Promise<void> {
  let picture = await readGray(sharp(file), TABLE_MAX_WIDTH_PX);
  cleanPaper(picture);
  const tilt = await tiltOf(picture);
  if (tilt !== 0) {
    const level = pictureOf(picture).rotate(tilt, { background: '#ffffff' });
    picture = await readGray(sharp(await level.png().toBuffer()), TABLE_MAX_WIDTH_PX);
  }
  removeRulings(picture);
  await pictureOf(picture).png().toFile(file);
}

/** A page of text for the digit reader: even light, no rulings, every line where it was. */
export async function pagePicture(file: string): Promise<OcrGrayPicture> {
  const picture = await readGray(sharp(file), TABLE_MAX_WIDTH_PX);
  cleanPaper(picture);
  removeRulings(picture, LINE.FAINT);
  return picture;
}

/** The same picture for the words only: the numbers in it are read already. */
export async function writeWithout(
  file: string,
  numbers: readonly OcrWord[],
  target: string,
): Promise<void> {
  const picture = await readGray(sharp(file), TABLE_MAX_WIDTH_PX);
  const { data, width, height } = picture;
  // The words are read from paper and ink alone: the marker of a ruling is paper to them.
  for (let at = 0; at < data.length; at += 1) {
    if (data.at(at) === RULED) {
      data.writeUInt8(WHITE, at);
    }
  }
  for (const { left, top, width: wide, height: high } of numbers) {
    // Marks and blurred edges reach over the digits themselves.
    const [from, to] = [Math.floor(top - high / 2), Math.ceil(top + high * 1.5)];
    for (let y = Math.max(0, from); y < Math.min(height, to); y += 1) {
      const end = Math.min(width, left + wide + RULE_BLUR_PX);
      data.fill(WHITE, y * width + Math.max(0, left - RULE_BLUR_PX), y * width + end);
    }
  }
  await pictureOf(picture).png().toFile(target);
}

/**
 * A prepared table for the digit reader. Faint rulings go too: a piece of one is a 1 to it. The words
 * keep them, because the soft edge of a long word looks the same.
 */
export async function digitPicture(file: string): Promise<OcrGrayPicture> {
  const picture = await readGray(sharp(file), TABLE_MAX_WIDTH_PX);
  removeRulings(picture, LINE.FAINT);
  return picture;
}
