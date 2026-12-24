import { FileErrorCode, FileFormat } from '@claw/shared-types';
import { parse } from 'csv-parse/sync';

import { CSV_DELIMITERS, DEFAULT_TABLE_NAME } from '../data.constants';
import { DataError } from '../data.error';
import type { DataContext, Dataset } from '../data.types';
import { tableFromRows } from '../utilities/cell.utility';
import { assertTables, assertWithin } from '../utilities/limits.utility';
import { decodeText } from '../utilities/text.utility';

// invariant(math): records read with each delimiter to tell which one the file uses.
const SAMPLE_RECORDS = 20;

/** Excel's first line that names the delimiter. It is not data. */
const SEPARATOR_LINE = /^"?sep=([,;\t|])"?\r?\n/i;

/**
 * By the rules first. Then as people type: a space after the comma, before a quote too; then a quote
 * in the middle of a cell (`27" wide`). A quote that never closes breaks all three.
 */
const LENIENCY = [{}, { ltrim: true }, { ltrim: true, relax_quotes: true }] as const;

function parseRecords(text: string, delimiter: string, to: number): string[][] {
  let failure: unknown;
  for (const lenient of LENIENCY) {
    try {
      return parse(text, {
        delimiter,
        relax_column_count: true,
        skip_empty_lines: true,
        to,
        ...lenient,
      });
    } catch (error) {
      failure ??= error;
    }
  }
  throw failure;
}

/** The first records read with this delimiter, or none when quoting breaks: then it is not the one. */
function sampleRecords(text: string, delimiter: string): string[][] {
  try {
    return parseRecords(text, delimiter, SAMPLE_RECORDS);
  } catch {
    return [];
  }
}

/**
 * How well a delimiter explains the sample, best evidence first: the share of records with the same
 * width, the share of body cells that are numbers, the width. Null when it does not split the header
 * and at least half of the records.
 */
function scoreDelimiter(text: string, delimiter: string): number[] | null {
  const records = sampleRecords(text, delimiter);
  const [header = [], ...body] = records;
  const split = records.filter((record) => record.length > 1).length;
  if (header.length < 2 || split * 2 < records.length) {
    return null;
  }
  const widths = new Map<number, number>();
  for (const { length } of records) {
    widths.set(length, (widths.get(length) ?? 0) + 1);
  }
  const cells = body.flat();
  const numbers = cells.filter((cell) => /^[-+]?\d[\d.,]*$/.test(cell.trim())).length;
  const same = Math.max(...widths.values()) / records.length;
  return [same, numbers / Math.max(cells.length, 1), header.length];
}

function isBetter(score: readonly number[], than: readonly number[]): boolean {
  const decisive = score.findIndex((value, index) => value !== than.at(index));
  return decisive !== -1 && (score.at(decisive) ?? 0) > (than.at(decisive) ?? 0);
}

/** Counting characters in the header is not enough: `Options (S|M|L),Price` is comma separated. */
function detectDelimiter(text: string): string {
  let best: string = CSV_DELIMITERS[0];
  let most: number[] = [];
  for (const delimiter of CSV_DELIMITERS) {
    const score = scoreDelimiter(text, delimiter);
    if (score !== null && isBetter(score, most)) {
      best = delimiter;
      most = score;
    }
  }
  return best;
}

/** `known` is the delimiter of a file we wrote ourselves; any other file's is worked out. */
export function readDelimited(
  bytes: Buffer,
  context: DataContext,
  format: FileFormat,
  known?: string,
): Promise<Dataset> {
  const whole = decodeText(bytes);
  const named = known === undefined ? SEPARATOR_LINE.exec(whole) : null;
  const text = whole.slice(named?.[0].length ?? 0);
  const fallback = format === FileFormat.TSV ? '\t' : (known ?? detectDelimiter(text));
  const delimiter = named?.[1] ?? fallback;
  let rows: string[][];
  try {
    // Header + allowed rows + one more, so that too many is seen and refused, never cut.
    rows = parseRecords(text, delimiter, context.values.maxRows + 2);
  } catch (error) {
    const line = (error as { lines?: number }).lines ?? 0;
    throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'syntax', line });
  }
  assertWithin('rows', rows.length - 1, context.values.maxRows);
  const tables = [tableFromRows(DEFAULT_TABLE_NAME, rows, context)];
  assertTables(tables, context);
  return Promise.resolve({ kind: 'tables', tables, notes: [] });
}
