import { ARABIC_DIGIT, CELL_GAP, ROW_TOLERANCE, RULING_FRAGMENT } from './ocr.constants';
import { isRightToLeft, joinWords } from './ocr-text.utility';
import type { OcrSegment, OcrSpan, OcrTable, OcrTableCell, OcrWord } from './ocr.types';

function centre(word: OcrWord): number {
  return word.top + word.height / 2;
}

function medianHeight(words: readonly OcrWord[]): number {
  const heights = words.map((word) => word.height).sort((a, b) => a - b);
  return heights[Math.floor(heights.length / 2)] ?? 0;
}

function rowsOf(words: readonly OcrWord[], height: number): OcrWord[][] {
  const rows: OcrWord[][] = [];
  let last = Number.NEGATIVE_INFINITY;
  for (const word of [...words].sort((a, b) => centre(a) - centre(b))) {
    const row = rows.at(-1);
    if (row !== undefined && centre(word) - last <= height * ROW_TOLERANCE) {
      row.push(word);
    } else {
      rows.push([word]);
    }
    last = centre(word);
  }
  return rows;
}

function segmentsOf(row: readonly OcrWord[], height: number): OcrSegment[] {
  const segments: OcrSegment[] = [];
  for (const word of [...row].sort((a, b) => a.left - b.left)) {
    const current = segments.at(-1);
    if (current !== undefined && word.left - current.right <= height * CELL_GAP) {
      current.words.push(word);
      current.right = Math.max(current.right, word.left + word.width);
    } else {
      segments.push({ left: word.left, right: word.left + word.width, words: [word] });
    }
  }
  return segments;
}

/** Columns are the horizontal bands that multi-cell rows occupy; a title row does not merge them. */
function columnsOf(rows: readonly OcrSegment[][]): OcrSpan[] {
  const spans = rows
    .filter((segments) => segments.length > 1)
    .flat()
    .sort((a, b) => a.left - b.left);
  const columns: OcrSpan[] = [];
  for (const span of spans) {
    const current = columns.at(-1);
    if (current !== undefined && span.left <= current.right) {
      current.right = Math.max(current.right, span.right);
    } else {
      columns.push({ left: span.left, right: span.right });
    }
  }
  return columns;
}

function columnFor(segment: OcrSegment, columns: readonly OcrSpan[]): number {
  const score = (column: OcrSpan): number =>
    Math.min(column.right, segment.right) - Math.max(column.left, segment.left);
  let best = 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const [index, column] of columns.entries()) {
    if (score(column) > bestScore) {
      best = index;
      bestScore = score(column);
    }
  }
  return best;
}

/** Doubtful words, or one number that came out in pieces: more than one in Arabic digits in a cell. */
function isDoubted(words: readonly OcrWord[]): boolean {
  return (
    words.some((word) => word.isDoubtful === true) ||
    words.filter((word) => ARABIC_DIGIT.test(word.text)).length > 1
  );
}

function cellOf(words: readonly OcrWord[], rightToLeft: boolean): OcrTableCell {
  const ordered = [...words].sort((a, b) => (rightToLeft ? b.left - a.left : a.left - b.left));
  return {
    text: joinWords(ordered.map((word) => word.text)),
    confidence: Math.round(Math.min(...words.map((word) => word.confidence))),
    isDoubtful: isDoubted(words),
  };
}

/**
 * Rebuilds a grid from word boxes. A page without at least two columns in two rows is not a table:
 * its lines are kept as one column so nothing is lost, and `isTable` says so.
 */
export function buildTable(read: readonly OcrWord[]): OcrTable {
  const words = read.filter((word) => !RULING_FRAGMENT.test(word.text));
  const height = medianHeight(words);
  const rightToLeft = isRightToLeft(words.map((word) => word.text).join(' '));
  const rows = rowsOf(words, height).map((row) => segmentsOf(row, height));
  const columns = columnsOf(rows);
  const isTable = columns.length > 1 && rows.filter((row) => row.length > 1).length > 1;
  if (!isTable) {
    const lines = rows.map((row) => row.flatMap((segment) => segment.words));
    return { rows: lines.map((line) => [cellOf(line, rightToLeft)]), rightToLeft, isTable };
  }
  const grid = rows.map((row) => {
    const buckets = columns.map((): OcrWord[] => []);
    for (const segment of row) {
      buckets.at(columnFor(segment, columns))?.push(...segment.words);
    }
    const cells = buckets.map((bucket) =>
      bucket.length === 0 ? null : cellOf(bucket, rightToLeft),
    );
    // In a right-to-left table the first column is the rightmost one.
    return rightToLeft ? [...cells].reverse() : cells;
  });
  return { rows: grid, rightToLeft, isTable };
}
