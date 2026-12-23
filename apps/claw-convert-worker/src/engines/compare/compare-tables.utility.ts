/* oxlint-disable security/detect-object-injection -- indexes are the engine's own positions; keys are read from the object itself */
import { SAFE_DIGITS } from '../data/data.constants';
import type { Table } from '../data/data.types';
import { RawNumber } from '../data/raw-number';
import { cellText, isDecimalText } from '../data/utilities/cell.utility';
import { ChangeKind, CompareNote } from './compare.enum';
import { assertWithin } from './compare.error';
import type { Comparison, Difference, Place, ReportBounds, RowText } from './compare.types';
import { diffSequences, hunks } from './diff.utility';

/** Whether the file itself says what a column holds, as a sheet does and a CSV does not. */
function isTyped(table: Table, column: string): boolean {
  const index = table.columns.indexOf(column);
  return table.rows.some((row) => {
    const cell = row[index];
    return typeof cell === 'number' || typeof cell === 'boolean' || cell instanceof RawNumber;
  });
}

/** `5.00` and `TRUE` in a CSV are the 5 and the yes of the sheet it was saved from. `007` is a code. */
function valueText(text: string): string {
  if (isDecimalText(text) && text.length <= SAFE_DIGITS) {
    return String(Number(text));
  }
  return /^(?:true|false)$/i.test(text) ? text.toLowerCase() : text;
}

/** The text of each row. Where the `other` file types a column and this one may not, values count. */
function project(table: Table, columns: readonly string[], other?: Table): string[][] {
  const chosen = columns.map((column) => ({
    index: table.columns.indexOf(column),
    byValue: other !== undefined && isTyped(table, column) !== isTyped(other, column),
  }));
  return table.rows.map((row) =>
    chosen.map(({ index, byValue }) => {
      const text = cellText(row[index] ?? null);
      return byValue ? valueText(text) : text;
    }),
  );
}

/** A whole row with its column names; a long name in every row is refused while it adds up. */
function rowWriter(maxReportChars: number): RowText {
  let chars = 0;
  return (columns, row) => {
    const text = columns.map((column, index) => `${column}: ${row[index] ?? ''}`).join(' | ');
    chars += text.length;
    assertWithin('outputBytes', chars, maxReportChars);
    return text;
  };
}

function cells(
  columns: readonly string[],
  first: readonly string[],
  second: readonly string[],
  place: Place,
): Difference[] {
  return columns.flatMap((column, index) =>
    first[index] === second[index]
      ? []
      : [
          {
            kind: ChangeKind.CHANGED,
            place: { ...place, column },
            before: first[index] ?? '',
            after: second[index] ?? '',
          },
        ],
  );
}

/** The first column whose values name each row once in both tables and mostly match. */
function keyColumn(columns: readonly string[], first: string[][], second: string[][]): number {
  const unique = (rows: string[][], index: number): Set<string> | null => {
    const keys = new Set(rows.map((row) => row[index] ?? ''));
    return keys.size === rows.length && !keys.has('') ? keys : null;
  };
  return columns.findIndex((_, index) => {
    const a = unique(first, index);
    const b = unique(second, index);
    if (a === null || b === null) {
      return false;
    }
    const shared = [...a].filter((key) => b.has(key)).length;
    return shared > 0 && shared * 2 >= Math.min(a.size, b.size);
  });
}

function byKey(
  columns: readonly string[],
  key: number,
  first: string[][],
  second: string[][],
  table: Place,
  wholeRow: RowText,
): Comparison {
  const keyOf = (row: readonly string[]): string => row[key] ?? '';
  const secondRows = new Map(second.map((row, index) => [keyOf(row), index]));
  const firstKeys = new Set(first.map(keyOf));
  const differences: Difference[] = [];
  const matched: number[] = [];
  const named = (row: readonly string[]): Place => ({
    ...table,
    key: `${columns[key] ?? ''} = ${keyOf(row)}`,
  });
  for (const [index, row] of first.entries()) {
    const at = secondRows.get(keyOf(row));
    if (at === undefined) {
      const place = { ...named(row), row: index + 1 };
      differences.push({ kind: ChangeKind.REMOVED, place, before: wholeRow(columns, row) });
      continue;
    }
    matched.push(at);
    const place = { ...named(row), row: index + 1, secondRow: at + 1 };
    differences.push(...cells(columns, row, second[at] ?? [], place));
  }
  for (const [index, row] of second.entries()) {
    if (!firstKeys.has(keyOf(row))) {
      const place = { ...named(row), secondRow: index + 1 };
      differences.push({ kind: ChangeKind.ADDED, place, after: wholeRow(columns, row) });
    }
  }
  const moved = matched.some((at, index) => index > 0 && at < (matched[index - 1] ?? 0));
  return { differences, notes: moved ? [CompareNote.ROWS_REORDERED] : [] };
}

function byOrder(
  columns: readonly string[],
  first: string[][],
  second: string[][],
  table: Place,
  maxDifferences: number,
  wholeRow: RowText,
): Difference[] {
  const signature = (row: readonly string[]): string => JSON.stringify(row);
  const steps = diffSequences(first.map(signature), second.map(signature), maxDifferences * 2);
  return hunks(steps).flatMap((hunk) => {
    const count = Math.max(hunk.removed.length, hunk.inserted.length);
    return Array.from({ length: count }, (_, index): Difference[] => {
      const a = hunk.removed[index];
      const b = hunk.inserted[index];
      const before = a === undefined ? undefined : first[a];
      const after = b === undefined ? undefined : second[b];
      const place = {
        ...table,
        ...(a !== undefined && { row: a + 1 }),
        ...(b !== undefined && { secondRow: b + 1 }),
      };
      if (before !== undefined && after !== undefined) {
        return cells(columns, before, after, place);
      }
      return before === undefined
        ? [{ kind: ChangeKind.ADDED, place, after: wholeRow(columns, after ?? []) }]
        : [{ kind: ChangeKind.REMOVED, place, before: wholeRow(columns, before) }];
    }).flat();
  });
}

/** With no column in common every row differs, so both sides are listed in full. */
function allRows(first: Table, second: Table, table: Place, wholeRow: RowText): Difference[] {
  return [
    ...project(first, first.columns).map((row, index) => ({
      kind: ChangeKind.REMOVED,
      place: { ...table, row: index + 1 },
      before: wholeRow(first.columns, row),
    })),
    ...project(second, second.columns).map((row, index) => ({
      kind: ChangeKind.ADDED,
      place: { ...table, secondRow: index + 1 },
      after: wholeRow(second.columns, row),
    })),
  ];
}

function onePair(
  first: Table,
  second: Table,
  table: Place,
  maxDifferences: number,
  wholeRow: RowText,
): Comparison {
  const common = first.columns.filter((column) => second.columns.includes(column));
  const differences: Difference[] = [
    ...first.columns
      .filter((column) => !second.columns.includes(column))
      .map((column) => ({ kind: ChangeKind.REMOVED, place: { ...table, column } })),
    ...second.columns
      .filter((column) => !first.columns.includes(column))
      .map((column) => ({ kind: ChangeKind.ADDED, place: { ...table, column } })),
  ];
  const shared = second.columns.filter((column) => first.columns.includes(column));
  const reordered = common.some((column, index) => shared[index] !== column);
  const notes = reordered ? [CompareNote.COLUMNS_REORDERED] : [];
  if (common.length === 0) {
    return { differences: [...differences, ...allRows(first, second, table, wholeRow)], notes };
  }
  const a = project(first, common, second);
  const b = project(second, common, first);
  const key = keyColumn(common, a, b);
  const rows =
    key === -1
      ? { differences: byOrder(common, a, b, table, maxDifferences, wholeRow), notes: [] }
      : byKey(common, key, a, b, table, wholeRow);
  return { differences: [...differences, ...rows.differences], notes: [...notes, ...rows.notes] };
}

/** Tables are matched by name; when each file has one, the two are matched whatever their names. */
export function compareTables(
  first: readonly Table[],
  second: readonly Table[],
  { maxDifferences, maxReportChars }: ReportBounds,
): Comparison {
  const wholeRow = rowWriter(maxReportChars);
  const single = first.length === 1 && second.length === 1;
  const differences: Difference[] = [];
  const notes: CompareNote[] = [];
  for (const table of first) {
    const other = single ? second[0] : second.find((candidate) => candidate.name === table.name);
    if (other === undefined) {
      differences.push({ kind: ChangeKind.REMOVED, place: { table: table.name } });
      continue;
    }
    const result = onePair(
      table,
      other,
      single ? {} : { table: table.name },
      maxDifferences,
      wholeRow,
    );
    differences.push(...result.differences);
    notes.push(...result.notes);
  }
  const unmatched = single
    ? []
    : second.filter((table) => !first.some((candidate) => candidate.name === table.name));
  differences.push(
    ...unmatched.map((table) => ({ kind: ChangeKind.ADDED, place: { table: table.name } })),
  );
  return { differences, notes: [...new Set(notes)] };
}
