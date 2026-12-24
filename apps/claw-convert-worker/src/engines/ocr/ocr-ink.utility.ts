/* oxlint-disable security/detect-object-injection -- indexes are this file's own pixel and list positions */
import sharp from 'sharp';

import { INK_THRESHOLD, LINE, RULED, WHITE } from './ocr.constants';
import type { OcrBox, OcrGrayPicture, OcrInkRow, OcrInkRun, OcrTextLine } from './ocr.types';

/** Every connected piece darker than `below`. A run of such pixels joins the runs it touches above. */
export function inkPieces({ data, width, height }: OcrGrayPicture, below: number): OcrBox[] {
  const boxes: OcrBox[] = [];
  const parents: number[] = [];
  const rootOf = (run: number): number => {
    let at = run;
    while (parents[at] !== at) {
      at = parents[at] ?? at;
    }
    parents[run] = at;
    return at;
  };
  const join = (one: number, other: number): void => {
    const [keep, drop] = [rootOf(one), rootOf(other)].sort((a, b) => a - b);
    const [box, gone] = [boxes[keep ?? 0], boxes[drop ?? 0]];
    if (keep === undefined || drop === undefined || keep === drop || !box || !gone) {
      return;
    }
    parents[drop] = keep;
    box.left = Math.min(box.left, gone.left);
    box.right = Math.max(box.right, gone.right);
    box.bottom = Math.max(box.bottom, gone.bottom);
  };
  let above: OcrInkRun[] = [];
  for (let y = 0; y < height; y += 1) {
    const runs: OcrInkRun[] = [];
    const first = y * width;
    for (let x = 0; x < width; x += 1) {
      if ((data[first + x] ?? WHITE) >= below) {
        continue;
      }
      const left = x;
      while (x < width && (data[first + x] ?? WHITE) < below) {
        x += 1;
      }
      const id = boxes.push({ left, right: x, top: y, bottom: y + 1 }) - 1;
      parents.push(id);
      runs.push({ left, right: x, id });
    }
    let next = 0;
    for (const run of runs) {
      while (next < above.length && (above[next]?.right ?? 0) < run.left) {
        next += 1;
      }
      for (let at = next; at < above.length; at += 1) {
        const other = above[at];
        if (other === undefined || other.left > run.right) {
          break;
        }
        join(run.id, other.id);
      }
    }
    above = runs;
  }
  return boxes.filter((_, id) => parents[id] === id);
}

function heightOf({ top, bottom }: OcrBox): number {
  return bottom - top;
}

function centreOf({ top, bottom }: OcrBox): number {
  return (top + bottom) / 2;
}

function shareOf(values: readonly number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.at(Math.floor((sorted.length - 1) * share)) ?? 0;
}

/** How high a digit or a letter is here: specks, dots and what is left of a frame do not count. */
function textHeight(pieces: readonly OcrBox[]): number {
  const high = shareOf(pieces.map(heightOf), LINE.HIGH_SHARE);
  const letters = pieces
    .map(heightOf)
    .filter((one) => one >= high * LINE.TALL && one <= high * LINE.TOO_TALL);
  return shareOf(letters, 0.5);
}

function rowsOf(pieces: readonly OcrBox[], text: number): OcrInkRow[] {
  const isTall = (piece: OcrBox): boolean => heightOf(piece) >= text * LINE.TALL;
  const rows: { centres: number[]; pieces: OcrBox[] }[] = [];
  for (const piece of pieces.filter(isTall).sort((a, b) => centreOf(a) - centreOf(b))) {
    const row = rows.at(-1);
    if (row && centreOf(piece) - (row.centres.at(-1) ?? 0) <= text * LINE.ROW_STEP) {
      row.centres.push(centreOf(piece));
      row.pieces.push(piece);
    } else {
      rows.push({ centres: [centreOf(piece)], pieces: [piece] });
    }
  }
  const made = rows.map((row) => ({ centre: shareOf(row.centres, 0.5), pieces: row.pieces }));
  // Zeros, points and commas are small: they belong to the row they are nearest to.
  // Both lists go down the page together: noise can be a hundred thousand such pieces.
  let at = 0;
  const small = pieces.filter((one) => !isTall(one)).sort((a, b) => centreOf(a) - centreOf(b));
  for (const piece of small) {
    const away = (row: number): number =>
      Math.abs((made[row]?.centre ?? Number.POSITIVE_INFINITY) - centreOf(piece));
    while (away(at + 1) <= away(at) && at + 1 < made.length) {
      at += 1;
    }
    if (away(at) <= text * LINE.REACH) {
      made[at]?.pieces.push(piece);
    }
  }
  return made;
}

function lineOf(pieces: readonly OcrBox[], row: OcrInkRow, text: number): OcrTextLine {
  const tall = pieces.filter((piece) => heightOf(piece) >= text * LINE.TALL);
  const highest = pieces.reduce((most, piece) => Math.max(most, heightOf(piece)), 0);
  const [first] = pieces;
  const box = { ...(first ?? { left: 0, right: 0, top: 0, bottom: 0 }) };
  for (const piece of pieces) {
    box.left = Math.min(box.left, piece.left);
    box.right = Math.max(box.right, piece.right);
    box.top = Math.min(box.top, piece.top);
    box.bottom = Math.max(box.bottom, piece.bottom);
  }
  const size = Math.min(text * LINE.MAX_SIZE, Math.max(text * LINE.MIN_SIZE, highest));
  return {
    ...box,
    centre: tall.length === 0 ? row.centre : shareOf(tall.map(centreOf), 0.5),
    size,
  };
}

/** Whether a ruling between two columns stood there: over most of the height of a digit. */
function isRuled(
  { data, width, height }: OcrGrayPicture,
  { left, right, centre, text }: { left: number; right: number; centre: number; text: number },
): boolean {
  const [top, bottom] = [Math.round(centre - text / 2), Math.round(centre + text / 2)];
  let ruled = 0;
  for (let y = Math.max(0, top); left < right && y < Math.min(height, bottom); y += 1) {
    ruled += data.subarray(y * width + left, y * width + right).includes(RULED) ? 1 : 0;
  }
  return ruled * 2 > bottom - top;
}

/** The stretches of ink with a wide gap on both sides: the cells of a table, words of a wide print. */
export function textLines(picture: OcrGrayPicture): OcrTextLine[] {
  const strong = inkPieces(picture, INK_THRESHOLD).filter(
    (piece) => heightOf(piece) >= LINE.MIN_PIECE_PX,
  );
  const text = textHeight(strong);
  // Points, commas and Arabic zeros may be too faint to count as ink. A faint ruling is long.
  const isMark = (piece: OcrBox): boolean =>
    heightOf(piece) >= LINE.MIN_PIECE_PX &&
    Math.max(heightOf(piece), piece.right - piece.left) <= text * LINE.TALL;
  const pieces = [...strong, ...inkPieces(picture, LINE.FAINT).filter(isMark)];
  return rowsOf(pieces, text).flatMap((row) => {
    const cells: OcrBox[][] = [];
    let end = 0;
    for (const piece of [...row.pieces].sort((a, b) => a.left - b.left)) {
      const gap = { left: end, right: piece.left, centre: row.centre, text };
      if (cells.length === 0 || piece.left - end > text * LINE.GAP || isRuled(picture, gap)) {
        cells.push([]);
      }
      cells.at(-1)?.push(piece);
      end = Math.max(end, piece.right);
    }
    return cells.map((cell) => lineOf(cell, row, text));
  });
}

/** One line at the size the digit reader was taught with, dark on white, from the ink around it. */
export async function lineImage(
  { data, width, height }: OcrGrayPicture,
  line: OcrTextLine,
): Promise<OcrGrayPicture> {
  const high = Math.max(LINE.MIN_PIECE_PX, Math.round(line.size * LINE.WINDOW));
  const margin = Math.round(line.size * LINE.MARGIN);
  const top = Math.round(line.centre - high / 2);
  const left = line.left - margin;
  const wide = line.right - line.left + margin * 2;
  const cut = Buffer.alloc(wide * high, WHITE);
  for (let y = Math.max(0, -top); y < Math.min(high, height - top); y += 1) {
    const from = Math.max(0, left);
    const to = Math.min(width, left + wide);
    data.copy(cut, y * wide + from - left, (top + y) * width + from, (top + y) * width + to);
  }
  const small = await sharp(cut, { raw: { width: wide, height: high, channels: 1 } })
    .resize({
      width: Math.max(LINE.MIN_WIDTH_PX, Math.round((wide * LINE.HEIGHT_PX) / high)),
      height: LINE.HEIGHT_PX,
      fit: 'fill',
    })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data: small.data, width: small.info.width, height: small.info.height };
}
