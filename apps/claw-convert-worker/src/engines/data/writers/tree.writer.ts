import { FileErrorCode, FileLossNote } from '@claw/shared-types';
import { stringify as stringifyToml, TomlDate } from 'smol-toml';
import { stringify as stringifyYaml } from 'yaml';

import { DataError } from '../data.error';
import type {
  Cell,
  DataDocument,
  JsonWithRaw,
  Table,
  TreeValue,
  WrittenDocument,
} from '../data.types';
import { RawNumber } from '../raw-number';
import { cellText, exactNumber } from '../utilities/cell.utility';
import { isRecord, tableNames, tablesToTree } from '../utilities/tree.utility';

function written(text: string, notes: FileLossNote[] = []): Promise<WrittenDocument> {
  return Promise.resolve({ bytes: Buffer.from(text, 'utf8'), notes });
}

/** The same document with every date and kept number turned into what the format can say. */
function plain(value: TreeValue, leaf: (cell: Cell) => unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => plain(item, leaf));
  }
  return isRecord(value)
    ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item, leaf)]))
    : leaf(value);
}

function jsonLeaf(cell: Cell): unknown {
  if (cell instanceof RawNumber) {
    return (JSON as unknown as JsonWithRaw).rawJSON(cell.text);
  }
  return cell instanceof Date ? cellText(cell) : cell;
}

/** Written by hand, not through an object: an object would move a column named `2023` to the front. */
function jsonRecords(table: Table, indent: string): string {
  const keys = table.columns.map((column) => JSON.stringify(column));
  const records = table.rows.map((row) => {
    const fields = keys.map(
      (key, index) => `${indent}    ${key}: ${JSON.stringify(jsonLeaf(row.at(index) ?? null))}`,
    );
    return `${indent}  {\n${fields.join(',\n')}\n${indent}  }`;
  });
  return records.length === 0 ? '[]' : `[\n${records.join(',\n')}\n${indent}]`;
}

export function writeJson({ content }: DataDocument): Promise<WrittenDocument> {
  if ('tree' in content) {
    return written(`${JSON.stringify(plain(content.tree, jsonLeaf), null, 2)}\n`);
  }
  const { tables } = content;
  const [first] = tables;
  if (tables.length === 1 && first !== undefined) {
    return written(`${jsonRecords(first, '')}\n`);
  }
  const names = tableNames(tables);
  const lists = tables.map(
    (table, index) => `  ${JSON.stringify(names.at(index))}: ${jsonRecords(table, '  ')}`,
  );
  return written(`{\n${lists.join(',\n')}\n}\n`);
}

/** Big integers go out as integers; other numbers too long to be exact as text, which keeps them. */
function exactLeaf(cell: Cell): unknown {
  if (cell instanceof RawNumber) {
    return /^-?\d+$/.test(cell.text) ? BigInt(cell.text) : (exactNumber(cell) ?? cell.text);
  }
  return cell instanceof Date ? cellText(cell) : cell;
}

function yamlRecords(table: Table): Map<string, unknown>[] {
  return table.rows.map(
    (row) =>
      new Map(table.columns.map((column, index) => [column, exactLeaf(row.at(index) ?? null)])),
  );
}

function yamlValue(content: DataDocument['content']): unknown {
  if ('tree' in content) {
    return plain(content.tree, exactLeaf);
  }
  const names = tableNames(content.tables);
  const lists = content.tables.map((table) => yamlRecords(table));
  return lists.length === 1 ? lists[0] : new Map(names.map((name, at) => [name, lists.at(at)]));
}

/** `compat`: text such as NO or 1:30 is quoted, or a YAML 1.1 reader takes it for something else. */
export function writeYaml({ content }: DataDocument): Promise<WrittenDocument> {
  const options = { aliasDuplicateObjects: false, compat: 'yaml-1.1' } as const;
  return written(stringifyYaml(yamlValue(content), options));
}

/** TOML has dates of its own: a day, a time or both. */
function tomlLeaf(cell: Cell): unknown {
  if (cell instanceof Date) {
    return cell instanceof TomlDate ? cell : new TomlDate(cellText(cell));
  }
  return exactLeaf(cell);
}

/** TOML has no null: empty values are left out, and the user is told. */
function withoutNulls(value: unknown, notes: Set<FileLossNote>): unknown {
  if (Array.isArray(value)) {
    const kept = value.filter((item) => item !== null);
    if (kept.length !== value.length) {
      notes.add(FileLossNote.FORMATTING);
    }
    return kept.map((item) => withoutNulls(item, notes));
  }
  if (typeof value !== 'object' || value === null || value instanceof Date) {
    return value;
  }
  const entries = Object.entries(value).filter(([, item]) => item !== null);
  if (entries.length !== Object.keys(value).length) {
    notes.add(FileLossNote.FORMATTING);
  }
  return Object.fromEntries(entries.map(([key, item]) => [key, withoutNulls(item, notes)]));
}

/** A TOML document is a table: a bare list goes under `rows`. */
export function writeToml({ content }: DataDocument): Promise<WrittenDocument> {
  const tree = 'tree' in content ? content.tree : tablesToTree(content.tables);
  const notes = new Set<FileLossNote>();
  const root = isRecord(tree) ? tree : { rows: tree };
  const clean = withoutNulls(plain(root, tomlLeaf), notes) as Record<string, unknown>;
  let text: string;
  try {
    text = stringifyToml(clean);
  } catch {
    throw new DataError(FileErrorCode.UNSUPPORTED_SOURCE, { reason: 'toml_shape' });
  }
  return written(`${text}\n`, [...notes]);
}
