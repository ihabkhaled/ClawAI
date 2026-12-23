import { FileErrorCode, FileLossNote } from '@claw/shared-types';
import { TomlDate } from 'smol-toml';

import { DEFAULT_TABLE_NAME } from '../data.constants';
import { DataError } from '../data.error';
import type { Cell, DataContext, Flattening, KeyOrder, Table, TreeValue } from '../data.types';
import { RawNumber } from '../raw-number';
import { cellText, fromBigInt, uniqueNames } from './cell.utility';
import { assertWithin } from './limits.utility';

export function isRecord(value: TreeValue): value is { [key: string]: TreeValue } {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Date) &&
    !(value instanceof RawNumber)
  );
}

/** Turns a parser's output into TreeValue, counting nodes and depth. Own keys only. */
export function toTree(input: unknown, context: DataContext): TreeValue {
  let nodes = 0;
  let chars = 0;
  const walk = (value: unknown, depth: number): TreeValue => {
    nodes += 1;
    assertWithin('nodes', nodes, context.values.maxCells);
    assertWithin('depth', depth, context.values.maxDepth);
    if (typeof value === 'bigint') {
      return fromBigInt(value);
    }
    // An alias repeats one text many times: every one is written out.
    chars += typeof value === 'string' ? value.length : 0;
    assertWithin('inflatedBytes', chars, context.values.maxInflatedBytes);
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      return value;
    }
    if (value === null || value === undefined) {
      return null;
    }
    if (value instanceof Date || value instanceof RawNumber) {
      return value;
    }
    if (Array.isArray(value)) {
      return value.map((item) => walk(item, depth + 1));
    }
    if (value instanceof Map || value instanceof Set || typeof value !== 'object') {
      throw new DataError(FileErrorCode.UNSUPPORTED_SOURCE, { reason: 'value_type' });
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, walk(item, depth + 1)]),
    );
  };
  return walk(input, 0);
}

function jsonSafe(item: unknown): unknown {
  return item instanceof RawNumber ? item.text : item;
}

/** A sheet cell holds a day and time without a zone; a TOML time or zoned date stays text. */
function leafCell(value: Cell): Cell {
  if (!(value instanceof TomlDate)) {
    return value;
  }
  const isPlain = value.isDate() || (value.isDateTime() && value.isLocal());
  return isPlain ? new Date(value.getTime()) : cellText(value);
}

/** The fields of a record in the order of the file, without XML namespace declarations. */
function fieldsOf(
  value: { [key: string]: TreeValue },
  keyOrder: KeyOrder | undefined,
): [string, TreeValue][] {
  const entries = Object.entries(value).filter(([key]) => !/^@xmlns(?::|$)/.test(key));
  const rank = (key: string): number => keyOrder?.get(key) ?? Number.MAX_SAFE_INTEGER;
  return keyOrder === undefined ? entries : entries.sort(([a], [b]) => rank(a) - rank(b));
}

/** Nested objects become dot-path columns; a list inside a record stays as JSON text. */
function flatten(
  value: TreeValue,
  prefix: string,
  into: Map<string, Cell>,
  options: Flattening,
): void {
  if (Array.isArray(value)) {
    options.notes.add(FileLossNote.LAYOUT);
    into.set(
      prefix,
      JSON.stringify(value, (_, item: unknown) => jsonSafe(item)),
    );
    return;
  }
  if (!isRecord(value)) {
    into.set(prefix, leafCell(value));
    return;
  }
  const entries = fieldsOf(value, options.keyOrder);
  if (entries.length === 0 && prefix !== '') {
    into.set(prefix, '{}');
  }
  for (const [key, item] of entries) {
    flatten(item, prefix === '' ? key : `${prefix}.${key}`, into, options);
  }
}

function tableOf(
  name: string,
  items: readonly TreeValue[],
  options: Flattening,
  context: DataContext,
  used = { cells: 0 },
): Table {
  assertWithin('rows', items.length, context.values.maxRows);
  const columns = new Set<string>();
  const rowRecords = items.map((item) => {
    const record = new Map<string, Cell>();
    flatten(item, isRecord(item) ? '' : 'value', record, options);
    for (const key of record.keys()) {
      columns.add(key);
    }
    assertWithin('columns', columns.size, context.values.maxColumns);
    return record;
  });
  // Every record is padded to all the columns, over all tables.
  used.cells += (items.length + 1) * columns.size;
  assertWithin('cells', used.cells, context.values.maxCells);
  const keys = [...columns];
  return {
    name,
    columns: uniqueNames(keys, 'column'),
    rows: rowRecords.map((record) => keys.map((key) => record.get(key) ?? null)),
  };
}

/**
 * `{"count":2,"results":[{..},{..}]}`: one list of records with plain fields around it. Each record
 * is a row and the fields repeat on every row: nothing is lost, nothing is squeezed into one cell.
 */
function listInside(
  fields: readonly [string, TreeValue][],
  { values }: DataContext,
): { name: string; items: TreeValue[] } | null {
  const [found, ...others] = fields.filter(([, item]) => Array.isArray(item) || isRecord(item));
  const [name = '', list = null] = found ?? [];
  const isList = Array.isArray(list) && list.length > 0 && list.every((item) => isRecord(item));
  if (!isList || others.length > 0) {
    return null;
  }
  const around = fields.filter(([key]) => key !== name);
  // Before they are repeated: every row gets a copy of each.
  assertWithin('columns', around.length, values.maxColumns);
  assertWithin('cells', around.length * list.length, values.maxCells);
  const taken = new Set(around.map(([key]) => key));
  const items = list.map((item) => {
    const own = Object.entries(item).map(([key, field]): [string, TreeValue] => [
      taken.has(key) ? `${name}.${key}` : key,
      field,
    ]);
    return Object.fromEntries([...around, ...own]);
  });
  return { name, items };
}

/**
 * The tables inside a document: `{catalog:{book:[..]}}` is the books, an object of record lists is
 * one table per list, anything else is one table.
 */
export function treeToTables(
  tree: TreeValue,
  notes: Set<FileLossNote>,
  context: DataContext,
  keyOrder?: KeyOrder,
): Table[] {
  const options: Flattening = { notes, keyOrder };
  let value = tree;
  let name = DEFAULT_TABLE_NAME;
  while (isRecord(value)) {
    const entries = fieldsOf(value, keyOrder);
    const only = entries.length === 1 ? entries[0] : undefined;
    if (only === undefined || !(isRecord(only[1]) || Array.isArray(only[1]))) {
      break;
    }
    [name, value] = only;
  }
  const inner = isRecord(value) ? listInside(fieldsOf(value, keyOrder), context) : null;
  if (inner !== null) {
    return [tableOf(inner.name, inner.items, options, context)];
  }
  if (Array.isArray(value)) {
    return [tableOf(name, value, options, context)];
  }
  const lists: [string, TreeValue][] = isRecord(value) ? Object.entries(value) : [];
  const isWorkbook =
    lists.length > 1 &&
    lists.every(([, list]) => Array.isArray(list) && list.every((item) => isRecord(item)));
  if (isWorkbook) {
    assertWithin('tables', lists.length, context.values.maxTables);
    const used = { cells: 0 };
    return lists.map(([key, list]) => tableOf(key, list as TreeValue[], options, context, used));
  }
  return [tableOf(name, [value], options, context)];
}

function records(table: Table): TreeValue[] {
  return table.rows.map((row) =>
    Object.fromEntries(table.columns.map((column, index) => [column, row.at(index) ?? null])),
  );
}

export function tableNames(tables: readonly Table[]): string[] {
  return uniqueNames(
    tables.map((table) => table.name),
    'table',
  );
}

/** One table is a list of records; several are an object of lists, keyed by table name. */
export function tablesToTree(tables: readonly Table[]): TreeValue {
  const [first] = tables;
  if (tables.length === 1 && first !== undefined) {
    return records(first);
  }
  const names = tableNames(tables);
  return Object.fromEntries(tables.map((table, index) => [names.at(index) ?? '', records(table)]));
}
