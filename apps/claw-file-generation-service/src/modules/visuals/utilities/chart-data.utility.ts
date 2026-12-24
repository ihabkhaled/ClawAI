import { FileErrorCode } from '@claw/shared-types';
import { parse } from 'csv-parse/sync';

import { DECIMAL_COMMA_LANGUAGES, DIGIT_ZEROS } from '../constants/visual.constants';
import { Aggregate, ChartType, VisualCheck } from '../enums/visual.enum';
import type {
  ChartData,
  ChartSpec,
  NumberSeparator,
  UnprovenMarks,
  VisualLimits,
} from '../types/visual.types';
import { within } from './spec-parse.utility';
import { VisualError } from './visual-error.utility';

/** The plotted numbers: from the spec, or computed by code from the CSV. Never retyped by a model. */
export function resolveChartData(
  spec: ChartSpec,
  csv: string | undefined,
  limits: VisualLimits,
): ChartData {
  const inline = spec.table === undefined;
  const unproven = unprovenMarks(inline ? ',' : delimiterOf(csv ?? ''), spec.locale);
  const read = inline ? inlineData(spec) : tableData(spec, csv, unproven, limits);
  const data = spec.chart === ChartType.SCATTER ? withXValues(read, unproven, inline) : read;
  checkChartData(spec.chart, data, limits);
  return data;
}

/** Western digits, no currency, percent or space. */
function plainDigits(cell: string): string {
  let text = '';
  for (const char of cell.trim()) {
    const code = char.codePointAt(0) ?? 0;
    const zero = DIGIT_ZEROS.find((start) => code >= start && code <= start + 9);
    text += zero === undefined ? char : String(code - zero);
  }
  return text.replaceAll(/[$€£¥%\s\u00a0]/gu, '').replaceAll('\u2212', '-');
}

/**
 * "1,234.5", "-5", "12 %" and native digits are numbers. `mark` is the decimal separator: "1.234,5"
 * is a number only with ",". What fits neither reading is null.
 */
export function toNumber(cell: string, mark: NumberSeparator = '.'): number | null {
  const text = plainDigits(cell);
  const groupMark = mark === '.' ? ',' : '.';
  const [integer = '', ...fraction] = text.split(mark);
  const groups = integer.replace(/^[+-]/u, '').split(groupMark);
  const grouped = groups.length === 1 || groups.slice(1).every((group) => group.length === 3);
  const digits = [groups.join(''), ...fraction];
  if (!grouped || fraction.length > 1 || !digits.every((part) => /^\d+$/u.test(part))) {
    return null;
  }
  const value = Number(text.replaceAll(groupMark, '').replace(mark, '.'));
  return Number.isFinite(value) ? value : null;
}

/** The decimal separator one cell proves: "12,75", "0.750" and "1.234,5" do, "1.500" does not. */
function provenMark(cell: string): NumberSeparator | null {
  const text = plainDigits(cell).replace(/^[+-]/u, '');
  if (!/^\d[\d.,]*$/u.test(text)) {
    return null;
  }
  const dot = text.lastIndexOf('.');
  const comma = text.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) {
    return dot > comma ? '.' : ',';
  }
  const last = Math.max(dot, comma);
  if (last < 0) {
    return null;
  }
  const mark = dot >= 0 ? '.' : ',';
  if (text.indexOf(mark) !== last) {
    // Used twice, so it groups: "1.234.567".
    return mark === '.' ? ',' : '.';
  }
  const isGroup = text.length - last - 1 === 3 && last <= 3 && !text.startsWith('0');
  return isGroup ? null : mark;
}

/**
 * The numbers of one column. A cell that could be 1.5 or 1500 follows the rest of its column, then
 * the kind of file; with neither it is null, and the row is counted as left out, never guessed.
 */
function columnNumbers(cells: readonly string[], unproven: UnprovenMarks): Array<number | null> {
  const proven = new Set(cells.map(provenMark).filter((mark) => mark !== null));
  const [only] = proven;
  const column = proven.size === 1 && only !== undefined ? only : null;
  return cells.map((cell) => {
    const own = provenMark(cell) ?? column;
    if (own !== null) {
      return toNumber(cell, own);
    }
    const isPlain = !cell.includes('.') && !cell.includes(',');
    // Two cells that prove opposite things say nothing about a third.
    const guess = cell.includes(',') ? unproven[','] : unproven['.'];
    const mark = proven.size > 1 ? null : guess;
    if (isPlain) {
      return toNumber(cell);
    }
    return mark === null ? null : toNumber(cell, mark);
  });
}

/** A comma file cannot use a bare decimal comma; a semicolon file exists because its writer does. */
function unprovenMarks(delimiter: string, locale: string | undefined): UnprovenMarks {
  if (delimiter === ',') {
    return { '.': '.', ',': '.' };
  }
  const commaLanguage = DECIMAL_COMMA_LANGUAGES.has((locale ?? '').slice(0, 2).toLowerCase());
  const comma = commaLanguage ? ',' : null;
  return { '.': delimiter === ';' ? ',' : comma, ',': comma };
}

/** The x values of a scatter chart. A row whose x is not a number is left out and counted. */
function withXValues(data: ChartData, unproven: UnprovenMarks, inline: boolean): ChartData {
  const xs = columnNumbers(data.categories, unproven);
  const kept = [...xs.keys()].filter((index) => typeof xs.at(index) === 'number');
  if (kept.length === 0) {
    return data;
  }
  // A table row with an unreadable y is counted already.
  const newlySkipped = [...xs.keys()].filter(
    (index) =>
      xs.at(index) === null &&
      (inline || data.series.every((entry) => typeof entry.values.at(index) === 'number')),
  );
  return {
    categories: kept.map((index) => data.categories.at(index) ?? ''),
    series: data.series.map((entry) => ({
      ...entry,
      values: kept.map((index) => entry.values.at(index) ?? null),
    })),
    skippedRows: data.skippedRows + newlySkipped.length,
    xValues: kept.map((index) => xs.at(index) ?? 0),
  };
}

function inlineData(spec: ChartSpec): ChartData {
  if (spec.data === undefined) {
    throw new VisualError(FileErrorCode.SOURCE_MISSING, VisualCheck.NO_DATA);
  }
  const { categories, series } = spec.data;
  if (series.some((entry) => entry.values.length !== categories.length)) {
    throw new VisualError(FileErrorCode.SOURCE_CORRUPT, VisualCheck.SPEC);
  }
  return { categories, series, skippedRows: 0 };
}

function delimiterOf(csv: string): string {
  const firstLine = csv.split('\n', 1)[0] ?? '';
  const counted = [',', ';', '\t'].sort(
    (a, b) => firstLine.split(b).length - firstLine.split(a).length,
  );
  return counted[0] ?? ',';
}

function readRows(csv: string, limits: VisualLimits): string[][] {
  within(Buffer.byteLength(csv), limits.maxDataBytes, VisualCheck.DATA_BYTES);
  try {
    return parse(csv, {
      bom: true,
      delimiter: delimiterOf(csv),
      skip_empty_lines: true,
      relax_column_count: true,
      // One past the limit is enough to know it was passed.
      to: limits.maxRows + 2,
    }) as string[][];
  } catch {
    throw new VisualError(FileErrorCode.SOURCE_CORRUPT, VisualCheck.NO_DATA);
  }
}

function columnIndex(header: string[], name: string): number {
  const index = header.findIndex((cell) => cell.trim().toLowerCase() === name.toLowerCase());
  if (index === -1) {
    throw new VisualError(FileErrorCode.UNSUPPORTED_SOURCE, VisualCheck.BAD_COLUMN, {
      columns: header.slice(0, 20).join(', '),
    });
  }
  return index;
}

function tableData(
  spec: ChartSpec,
  csv: string | undefined,
  unproven: UnprovenMarks,
  limits: VisualLimits,
): ChartData {
  const table = spec.table;
  if (table === undefined || csv === undefined) {
    throw new VisualError(FileErrorCode.SOURCE_MISSING, VisualCheck.NO_DATA);
  }
  const [header = [], ...rows] = readRows(csv, limits);
  within(rows.length, limits.maxRows, VisualCheck.ROWS);
  within(table.values.length, limits.maxSeries, VisualCheck.SERIES);
  const categoryIndex = columnIndex(header, table.category);
  const picks = table.values.map((value) => {
    const index = columnIndex(header, value.column);
    const cells = rows.map((row) => row.at(index) ?? '');
    return { ...value, index, numbers: columnNumbers(cells, unproven) };
  });
  // Scatter and unaggregated columns keep every row; an aggregate groups equal categories.
  const grouped =
    spec.chart !== ChartType.SCATTER && picks.some((pick) => pick.aggregate !== undefined);
  const skipped = new Set<number>();
  const groups = new Map<string, { label: string; cells: number[][] }>();
  for (const [rowNumber, row] of rows.entries()) {
    const label = (row.at(categoryIndex) ?? '').trim();
    const key = grouped ? label : String(rowNumber);
    const group = groups.get(key) ?? { label, cells: picks.map((): number[] => []) };
    groups.set(key, group);
    for (const [position, pick] of picks.entries()) {
      const raw = (row.at(pick.index) ?? '').trim();
      const counted = raw === '' ? null : 1;
      const number = pick.numbers.at(rowNumber) ?? null;
      const value = pick.aggregate === Aggregate.COUNT ? counted : number;
      if (value === null) {
        skipped.add(rowNumber);
      } else {
        group.cells.at(position)?.push(value);
      }
    }
  }
  const entries = [...groups.values()];
  return {
    categories: entries.map((entry) => entry.label),
    series: picks.map((pick, position) => ({
      name: pick.column,
      values: entries.map((entry) => combine(entry.cells.at(position) ?? [], pick.aggregate)),
    })),
    skippedRows: skipped.size,
  };
}

function combine(values: number[], aggregate: Aggregate | undefined): number | null {
  if (values.length === 0) {
    return null;
  }
  const sum = values.reduce((total, value) => total + value, 0);
  switch (aggregate) {
    case Aggregate.AVG:
      return sum / values.length;
    case Aggregate.MIN:
      return values.reduce((low, value) => Math.min(low, value));
    case Aggregate.MAX:
      return values.reduce((high, value) => Math.max(high, value));
    case Aggregate.COUNT:
      return values.length;
    default:
      return sum;
  }
}

function checkChartData(chart: ChartType, data: ChartData, limits: VisualLimits): void {
  within(data.series.length, limits.maxSeries, VisualCheck.SERIES);
  within(data.categories.length * data.series.length, limits.maxPoints, VisualCheck.POINTS);
  const numbers = data.series.flatMap((entry) => entry.values).filter((value) => value !== null);
  if (numbers.length === 0) {
    throw new VisualError(FileErrorCode.SOURCE_MISSING, VisualCheck.NO_DATA);
  }
  if (chart !== ChartType.PIE && chart !== ChartType.DONUT) {
    return;
  }
  // A pie shows parts of one whole: no negative part, no second series.
  within(data.series.length, 1, VisualCheck.SERIES);
  if (numbers.some((value) => value < 0) || numbers.every((value) => value === 0)) {
    throw new VisualError(FileErrorCode.UNSUPPORTED_SOURCE, VisualCheck.PIE_NEGATIVE);
  }
  within(data.categories.length, limits.maxPieSlices, VisualCheck.PIE_SLICES);
}
