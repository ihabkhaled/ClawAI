import { CELL, WHITE } from './ocr.constants';
import type { OcrGrayPicture, OcrPictureCells } from './ocr.types';

/** Calls `visit` for every pixel with the patch it is in, patch after patch. */
function eachPixel(
  picture: OcrGrayPicture,
  visit: (value: number, index: number, cell: number) => void,
): void {
  const { data, width, height } = picture;
  const columns = Math.ceil(width / CELL.SIZE_PX);
  for (let row = 0; row < height; row += 1) {
    const first = Math.floor(row / CELL.SIZE_PX) * columns;
    for (let column = 0; column < width; column += 1) {
      const index = row * width + column;
      visit(data.readUInt8(index), index, first + Math.floor(column / CELL.SIZE_PX));
    }
  }
}

function cellsOf(picture: OcrGrayPicture): OcrPictureCells {
  const columns = Math.ceil(picture.width / CELL.SIZE_PX);
  const rows = Math.ceil(picture.height / CELL.SIZE_PX);
  const totals = Array.from({ length: columns * rows }, () => ({ count: 0, sum: 0, squares: 0 }));
  eachPixel(picture, (value, _, cell) => {
    const total = totals.at(cell);
    if (total !== undefined) {
      total.count += 1;
      total.sum += value;
      total.squares += value * value;
    }
  });
  const mean = Uint8Array.from(totals, ({ count, sum }) => sum / count);
  const flat = Uint8Array.from(totals, ({ count, sum, squares }) =>
    squares / count - (sum / count) ** 2 <= CELL.MAX_FLAT_DEVIATION ** 2 ? 1 : 0,
  );
  return { columns, rows, mean, flat };
}

function isEdge({ columns, rows }: OcrPictureCells, cell: number): boolean {
  const column = cell % columns;
  return cell < columns || cell >= columns * (rows - 1) || column === 0 || column === columns - 1;
}

/** Every cell takes the largest (or smallest) value up to `reach` away, along one axis. */
function spreadAlong(
  { columns, rows }: OcrPictureCells,
  values: Uint8Array,
  { reach, isLargest, isDown }: { reach: number; isLargest: boolean; isDown: boolean },
): Uint8Array {
  const [length, step] = isDown ? [rows, columns] : [columns, 1];
  return values.map((own, cell) => {
    const position = isDown ? Math.floor(cell / columns) : cell % columns;
    const last = cell + (Math.min(length - 1, position + reach) - position) * step;
    let chosen = own;
    for (let at = cell - Math.min(position, reach) * step; at <= last; at += step) {
      const value = values.at(at) ?? own;
      if (isLargest ? value > chosen : value < chosen) {
        chosen = value;
      }
    }
    return chosen;
  });
}

function spread(
  cells: OcrPictureCells,
  values: Uint8Array,
  reach: number,
  isLargest = true,
): Uint8Array {
  const across = spreadAlong(cells, values, { reach, isLargest, isDown: false });
  return spreadAlong(cells, across, { reach, isLargest, isDown: true });
}

/** The cells left, right, above and below that are inside the picture. */
function beside({ columns, rows }: OcrPictureCells, cell: number): number[] {
  const column = cell % columns;
  return [
    ...(column > 0 ? [cell - 1] : []),
    ...(column < columns - 1 ? [cell + 1] : []),
    ...(cell >= columns ? [cell - columns] : []),
    ...(cell < columns * (rows - 1) ? [cell + columns] : []),
  ];
}

/** Every cell connected to `start`, one step after the other; they are marked as seen. */
function connected(
  cells: OcrPictureCells,
  start: number,
  seen: Uint8Array,
  belongs: (from: number, to: number) => boolean,
): number[] {
  const found = [start];
  seen.fill(1, start, start + 1);
  for (const cell of found) {
    for (const next of beside(cells, cell)) {
      if (seen.at(next) === 0 && belongs(cell, next)) {
        seen.fill(1, next, next + 1);
        found.push(next);
      }
    }
  }
  return found;
}

function toneOf({ mean }: OcrPictureCells, members: readonly number[]): number {
  return members.reduce((sum, cell) => sum + (mean.at(cell) ?? 0), 0) / Math.max(1, members.length);
}

function mark(marks: Uint8Array, members: readonly number[]): void {
  for (const cell of members) {
    marks.fill(1, cell, cell + 1);
  }
}

/** The cells up to `reach` away from an area in both directions. It costs the area, not the picture. */
function around(
  { columns, rows }: OcrPictureCells,
  area: readonly number[],
  reach: number,
): number[] {
  const members = new Set(area);
  const found = new Set<number>();
  for (const cell of area) {
    const column = cell % columns;
    const row = Math.floor(cell / columns);
    for (let y = Math.max(0, row - reach); y <= Math.min(rows - 1, row + reach); y += 1) {
      for (
        let x = Math.max(0, column - reach);
        x <= Math.min(columns - 1, column + reach);
        x += 1
      ) {
        const next = y * columns + x;
        if (!members.has(next)) {
          found.add(next);
        }
      }
    }
  }
  return [...found];
}

/**
 * What lies around the sheet in a photo (a desk, a hand): areas of about one tone that reach the edge
 * of the picture and are darker than what they border on. The sheet's own margin borders on ink.
 */
function surroundings(cells: OcrPictureCells): Uint8Array {
  const { mean, flat } = cells;
  const seen = new Uint8Array(mean.length);
  const isAlike = (from: number, to: number): boolean =>
    flat.at(to) === 1 && Math.abs((mean.at(from) ?? 0) - (mean.at(to) ?? 0)) <= CELL.TONE_STEP;
  const outside = new Uint8Array(mean.length);
  for (const start of mean.keys()) {
    if (seen.at(start) === 1 || flat.at(start) === 0 || !isEdge(cells, start)) {
      continue;
    }
    const area = connected(cells, start, seen, isAlike);
    const border = around(cells, area, CELL.PAPER_REACH);
    if (toneOf(cells, area) < toneOf(cells, border) * CELL.DARKER_THAN_SHEET) {
      mark(outside, area);
    }
  }
  return outside;
}

/** A screenshot in dark mode: light words on a dark page. Dim light keeps the words the darker ones. */
function turnDarkPage(picture: OcrGrayPicture): void {
  const sorted = Uint8Array.from(picture.data).sort();
  const share = (part: number): number => sorted.at(Math.floor(sorted.length * part)) ?? WHITE;
  const paper = share(0.5);
  const isDarkPage =
    paper < CELL.DARK_BELOW && share(CELL.LIGHT_INK) - paper > paper - share(1 - CELL.LIGHT_INK);
  if (isDarkPage) {
    for (const [index, value] of picture.data.entries()) {
      picture.data.writeUInt8(WHITE - value, index);
    }
  }
}

/**
 * The dark filled areas of a table, with the words on them: gaps in a fill that never reach the edge
 * of the picture and are dark on average, because every letter has the fill around it, or no wider
 * than one stroke of a letter. White paper between two dark rows is neither.
 */
function darkFills(cells: OcrPictureCells, light: Uint8Array): Uint8Array {
  const isBelow = (cell: number, tone: number, share: number): boolean =>
    tone < (light.at(cell) ?? WHITE) * share;
  const dark = cells.mean.map((tone, cell) => (isBelow(cell, tone, CELL.DARK_SHARE) ? 1 : 0));
  // It starts where a patch and all around it is dark, wider than any letter, and goes on from there.
  const core = spread(cells, dark, CELL.FILL_REACH, false);
  const fills = new Uint8Array(dark.length);
  const seen = new Uint8Array(dark.length);
  for (const start of core.keys()) {
    if (core.at(start) === 1 && seen.at(start) === 0) {
      mark(
        fills,
        connected(cells, start, seen, (_, to) => dark.at(to) === 1),
      );
    }
  }
  if (!fills.includes(1)) {
    return fills;
  }
  const open = fills.map((isFill) => 1 - isFill);
  const paper = spread(cells, open, CELL.FILL_REACH, false);
  for (const start of seen.keys()) {
    if (seen.at(start) === 1) {
      continue;
    }
    const gap = connected(cells, start, seen, () => true);
    const isWords =
      isBelow(start, toneOf(cells, gap), CELL.WORDS_SHARE) ||
      !gap.some((cell) => paper.at(cell) === 1);
    if (isWords && !gap.some((cell) => isEdge(cells, cell))) {
      mark(fills, gap);
    }
  }
  return fills;
}

/** Light words on a dark fill become dark words on paper; recognition leaves them out otherwise. */
function turnDarkFills(picture: OcrGrayPicture, outside: Uint8Array): void {
  const cells = cellsOf(picture);
  const inside = cells.mean.map((tone, cell) => (outside.at(cell) === 1 ? 0 : tone));
  const light = spread(cells, inside, CELL.LIGHT_REACH);
  const fills = darkFills(cells, light);
  const tones = spread(cells, cells.mean, CELL.PAPER_REACH, false);
  const wide = spread(cells, fills, 1);
  const narrow = spread(cells, fills, 1, false);
  eachPixel(picture, (value, index, cell) => {
    if (wide.at(cell) === 1 && outside.at(cell) === 0) {
      const paper = light.at(cell) ?? WHITE;
      // As light as its fill is dark: the words become black, whatever colour the fill had.
      const turned = (paper * (paper - value)) / Math.max(1, paper - (tones.at(cell) ?? 0));
      // Where the fill ends a patch holds both, and both are to be light.
      const result = narrow.at(cell) === 1 ? turned : Math.max(value, turned);
      picture.data.writeUInt8(Math.min(WHITE, Math.max(0, result)), index);
    }
  });
}

/** Paper becomes white everywhere: every pixel is measured against the paper around it. */
function evenLight(picture: OcrGrayPicture, outside: Uint8Array): void {
  const cells = cellsOf(picture);
  const inside = cells.mean.map((tone, cell) => (outside.at(cell) === 1 ? 0 : tone));
  const levels = spread(cells, inside, CELL.PAPER_REACH);
  const hidden = spread(cells, outside, 2);
  eachPixel(picture, (value, index, cell) => {
    // Everything not clearly darker than the paper is paper: stains, faint edges, folds.
    const paper = Math.max(1, (levels.at(cell) ?? WHITE) * CELL.PAPER_SHARE);
    const lit = (value * WHITE) / paper;
    picture.data.writeUInt8(hidden.at(cell) === 1 ? WHITE : Math.min(WHITE, lit), index);
  });
}

/** Dark ink on evenly white paper, whatever the light, the desk and the colours of the table were. */
export function cleanPaper(picture: OcrGrayPicture): void {
  turnDarkPage(picture);
  const outside = surroundings(cellsOf(picture));
  turnDarkFills(picture, outside);
  evenLight(picture, outside);
}
