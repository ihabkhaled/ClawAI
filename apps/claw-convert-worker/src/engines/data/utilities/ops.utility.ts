import { FileErrorCode, FileFilterComparator, type FileOp, FileOpType } from '@claw/shared-types';

import type { ComparedCell } from '../amount.types';
import { DEFAULT_TABLE_NAME, ORDER_COMPARATORS } from '../data.constants';
import { DataError } from '../data.error';
import type { Cell, DataContext, Table } from '../data.types';
import { cellText, readNumbers, uniqueNames } from './cell.utility';
import { readDates } from './date.utility';
import { assertTables } from './limits.utility';

function invalid(reason: string, got = 0): DataError {
  return new DataError(FileErrorCode.UNSUPPORTED_SOURCE, { reason, got });
}

/** A 1-based position from the plan, checked against what the file really has. */
function position(value: number, length: number, what: string): number {
  if (!Number.isInteger(value) || value < 1 || value > length) {
    throw invalid(what, value);
  }
  return value - 1;
}

/**
 * What each cell of a column counts as: dates when more cells are dates than amounts (`03/02/2024`,
 * `5 Apr 2024`), else amounts. Null for a cell that is neither.
 */
function readValues(cells: readonly Cell[]): (number | null)[] {
  const numbers = readNumbers(cells);
  const dates = readDates(cells);
  const count = (values: readonly (number | null)[]): number =>
    values.filter((value) => value !== null).length;
  return count(dates) > count(numbers) ? dates : numbers;
}

/** Column operations need to know which sheet: with several and no choice, ask. */
function onlyTable(tables: readonly Table[]): Table {
  const [first] = tables;
  if (tables.length !== 1 || first === undefined) {
    const params = { reason: 'choose_sheet', got: tables.length };
    throw new DataError(FileErrorCode.NEEDS_CONFIRM, params);
  }
  return first;
}

/** Numbers by value, everything else by its text. */
function compareCells(left: ComparedCell, right: ComparedCell): number {
  return left.number !== null && right.number !== null
    ? left.number - right.number
    : left.text.localeCompare(right.text, undefined, { numeric: true });
}

function matches(
  cell: ComparedCell,
  comparator: FileFilterComparator,
  wanted: ComparedCell,
): boolean {
  if (comparator === FileFilterComparator.CONTAINS) {
    return cell.text.includes(wanted.text);
  }
  if (ORDER_COMPARATORS.has(comparator)) {
    // An empty cell is neither above nor below anything, and a word is not above a number.
    const comparable = cell.text !== '' && (wanted.number === null || cell.number !== null);
    const order = comparable ? compareCells(cell, wanted) : 0;
    return comparator === FileFilterComparator.GREATER ? order > 0 : order < 0;
  }
  const bothNumbers = cell.number !== null && wanted.number !== null;
  const equal = bothNumbers ? cell.number === wanted.number : cell.text === wanted.text;
  return comparator === FileFilterComparator.EQUALS ? equal : !equal;
}

/** A cell such as `1.2k` or `5 kg` against a number: leaving it out silently would be wrong. */
function assertComparable(cells: readonly ComparedCell[], wanted: ComparedCell): void {
  const unread = cells.filter((cell) => cell.number === null && /\p{N}/u.test(cell.text)).length;
  if (wanted.number !== null && unread > 0) {
    throw invalid('value_type', unread);
  }
}

function filtered(table: Table, op: Extract<FileOp, { type: FileOpType.FILTER }>): Table {
  const column = position(op.column, table.columns.length, 'column');
  if (!Object.values(FileFilterComparator).includes(op.comparator)) {
    throw invalid('comparator');
  }
  const values: Cell[] = [...table.rows.map((row) => row.at(column) ?? null), op.value];
  const numbers = readValues(values);
  const cells = values.map((value, index) => ({
    text: cellText(value).trim().toLowerCase(),
    number: numbers.at(index) ?? null,
  }));
  const wanted = cells.pop() ?? { text: '', number: null };
  if (ORDER_COMPARATORS.has(op.comparator)) {
    assertComparable(cells, wanted);
  }
  const rows = table.rows.filter((_, index) => {
    const cell = cells.at(index);
    return cell !== undefined && matches(cell, op.comparator, wanted);
  });
  if (rows.length === 0) {
    // A header-only file is not what anyone asked for.
    throw new DataError(FileErrorCode.CONVERSION_FAILED, { reason: 'empty_result' });
  }
  return { ...table, rows };
}

/**
 * A column that is mostly numbers is sorted by value, any other by its text. In both directions words
 * between numbers come after them, and empty cells last.
 */
function sorted(table: Table, op: Extract<FileOp, { type: FileOpType.SORT }>): Table {
  const column = position(op.column, table.columns.length, 'column');
  const direction = op.descending === true ? -1 : 1;
  const cells = table.rows.map((row) => row.at(column) ?? null);
  const numbers = readValues(cells);
  const filled = cells.filter((cell) => cellText(cell) !== '').length;
  const isNumeric = numbers.filter((value) => value !== null).length * 2 >= filled;
  const keyed = table.rows.map((row, index) => {
    const text = cellText(cells.at(index) ?? null);
    const number = isNumeric ? (numbers.at(index) ?? null) : null;
    const wordRank = isNumeric && number === null ? 1 : 0;
    return { row, text, number, rank: text === '' ? 2 : wordRank };
  });
  keyed.sort((a, b) => a.rank - b.rank || compareCells(a, b) * direction);
  return { ...table, rows: keyed.map(({ row }) => row) };
}

function deduped(table: Table, columns: readonly number[] | undefined): Table {
  const keys = columns?.map((value) => position(value, table.columns.length, 'column'));
  const seen = new Set<string>();
  const rows = table.rows.filter((row) => {
    const cells = keys === undefined ? row : keys.map((index) => row.at(index) ?? null);
    const key = JSON.stringify(cells.map((cell) => cellText(cell)));
    const fresh = !seen.has(key);
    seen.add(key);
    return fresh;
  });
  return { ...table, rows };
}

function chosenColumns(table: Table, keep: readonly number[]): Table {
  if (keep.length === 0 || new Set(keep).size !== keep.length) {
    throw invalid('column', keep.length);
  }
  const indexes = keep.map((value) => position(value, table.columns.length, 'column'));
  return {
    name: table.name,
    columns: uniqueNames(
      indexes.map((index) => table.columns.at(index) ?? ''),
      'column',
    ),
    rows: table.rows.map((row) => indexes.map((index) => row.at(index) ?? null)),
  };
}

function chosenSheets(tables: readonly Table[], keep: readonly number[]): Table[] {
  if (keep.length === 0 || new Set(keep).size !== keep.length) {
    throw invalid('sheet', keep.length);
  }
  return keep.flatMap((value) => tables.slice(position(value, tables.length, 'sheet'), value));
}

/** The columns of a table under the names an earlier one gave them: `name ` and `Name` are one column. */
function sameNames(tables: readonly Table[]): Table[] {
  const known = new Map<string, string>();
  return tables.map((table) => {
    const own = new Set(table.columns);
    const columns = table.columns.map((column) => {
      const key = column.normalize('NFKC').trim().toLowerCase();
      const name = known.get(key) ?? column;
      // Two columns of one table never become one.
      if (name !== column && own.has(name)) {
        return column;
      }
      own.add(name);
      known.set(key, name);
      return name;
    });
    return { ...table, columns };
  });
}

/** Rows of every table under one header, matched by column name. */
function merged(sources: readonly Table[], context: DataContext): Table {
  const tables = sameNames(sources);
  const [first] = tables;
  const sharesNothing = tables.some(
    (table) => !table.columns.some((column) => first?.columns.includes(column)),
  );
  if (first === undefined || sharesNothing) {
    throw new DataError(FileErrorCode.NEEDS_CONFIRM, { reason: 'no_common_columns' });
  }
  const columns = [...new Set(tables.flatMap((table) => table.columns))];
  assertTables([{ name: '', columns, rows: tables.flatMap((table) => table.rows) }], context);
  const rows = tables.flatMap((table) => {
    const at = new Map(table.columns.map((column, index) => [column, index]));
    return table.rows.map((row) =>
      columns.map((column) => row.at(at.get(column) ?? row.length) ?? null),
    );
  });
  return { name: first.name || DEFAULT_TABLE_NAME, columns, rows };
}

/** Applies one row or column operation, a sheet choice or a merge to the tables. */
export function applyOp(tables: Table[], op: FileOp, context: DataContext): Table[] {
  switch (op.type) {
    case FileOpType.SHEETS: {
      return chosenSheets(tables, op.keep);
    }
    case FileOpType.MERGE: {
      return [merged(tables, context)];
    }
    case FileOpType.FILTER: {
      return [filtered(onlyTable(tables), op)];
    }
    case FileOpType.SORT: {
      return [sorted(onlyTable(tables), op)];
    }
    case FileOpType.DEDUPE: {
      return [deduped(onlyTable(tables), op.columns)];
    }
    case FileOpType.COLUMNS: {
      return [chosenColumns(onlyTable(tables), op.keep)];
    }
    default: {
      throw new DataError(FileErrorCode.UNSUPPORTED_FORMAT, { reason: 'operation' });
    }
  }
}

function tooManyParts(got: number, max: number): DataError {
  return new DataError(FileErrorCode.LIMIT_EXCEEDED, { limit: 'outputFiles', got, max });
}

/** The parts of a split: by N rows, by the values of a column, or (neither) one per sheet. */
export function splitTables(
  tables: Table[],
  op: Extract<FileOp, { type: FileOpType.SPLIT }>,
  maxParts: number,
): Table[] {
  if (op.every === undefined && op.byColumn === undefined) {
    return tables;
  }
  const table = onlyTable(tables);
  const groups = new Map<string, Cell[][]>();
  if (op.byColumn === undefined) {
    const every = op.every ?? 0;
    if (!Number.isInteger(every) || every < 1) {
      throw invalid('split', every);
    }
    const parts = Math.ceil(table.rows.length / every);
    if (parts > maxParts) {
      throw tooManyParts(parts, maxParts);
    }
    for (let part = 0; part < parts; part += 1) {
      const rows = table.rows.slice(part * every, (part + 1) * every);
      groups.set(`${table.name}-${String(part + 1)}`, rows);
    }
  } else {
    const column = position(op.byColumn, table.columns.length, 'column');
    for (const row of table.rows) {
      const key = cellText(row.at(column) ?? null);
      const group = groups.get(key) ?? [];
      group.push(row);
      groups.set(key, group);
    }
  }
  if (groups.size > maxParts) {
    throw tooManyParts(groups.size, maxParts);
  }
  return [...groups].map(([name, rows]) => ({ name, columns: table.columns, rows }));
}
