/* oxlint-disable security/detect-non-literal-fs-filename -- the worker names every input path */
import { readFile } from 'node:fs/promises';

import { FileErrorCode, FileFormat, type FileJobInput, FileLossNote } from '@claw/shared-types';

import { SHEET_TIME_DAY } from '../data/data.constants';
import type { Cell, DataContext, DataSettingValues, Table } from '../data/data.types';
import { readDelimited } from '../data/readers/delimited.reader';
import { readXlsx } from '../data/readers/xlsx.reader';
import { tableFromRows } from '../data/utilities/cell.utility';
import { assertWithin } from '../data/utilities/limits.utility';
import { decodeText } from '../data/utilities/text.utility';
import { MailMergeReason } from './mail-merge.enum';
import { MailMergeError, overLimit } from './mail-merge.error';
import type { MergeTable, MergeTableOptions } from './mail-merge.types';

function badTable(): MailMergeError {
  return new MailMergeError(FileErrorCode.SOURCE_CORRUPT, MailMergeReason.BAD_TABLE);
}

function scalarText(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'object') {
    throw badTable();
  }
  return String(value);
}

function isRecord(item: unknown): item is Record<string, unknown> {
  return typeof item === 'object' && item !== null && !Array.isArray(item);
}

/** A JSON table is an array of flat objects; anything nested is refused, never flattened. */
function readJsonTable(bytes: Buffer, bounds: DataSettingValues, maxRows: number): Table {
  let value: unknown;
  try {
    value = JSON.parse(decodeText(bytes));
  } catch {
    throw badTable();
  }
  if (!Array.isArray(value) || !value.every(isRecord)) {
    throw badTable();
  }
  // Every row is widened to all the keys, so the size is checked before any row is built.
  if (value.length > maxRows) {
    throw overLimit('rows', value.length, maxRows);
  }
  const names = new Set<string>();
  for (const item of value) {
    for (const key of Object.keys(item)) {
      names.add(key);
    }
    assertWithin('columns', names.size, bounds.maxColumns);
  }
  assertWithin('cells', (value.length + 1) * names.size, bounds.maxCells);
  const keys = [...names];
  const rows = value.map((item) => {
    const own = new Map(Object.entries(item));
    return keys.map((key) => scalarText(own.get(key)));
  });
  return tableFromRows('json', [keys, ...rows]);
}

async function readRaw(
  input: FileJobInput,
  options: MergeTableOptions,
): Promise<{ table: Table | undefined; hasLostFormatting: boolean }> {
  const bytes = await readFile(input.path);
  if (input.format === FileFormat.JSON) {
    return {
      table: readJsonTable(bytes, options.data, options.values.maxRows),
      hasLostFormatting: false,
    };
  }
  // The data engine's own readers, with its bounds: one place parses CSV and XLSX.
  const context: DataContext = { values: options.data, maxEntries: options.maxEntries };
  const dataset =
    input.format === FileFormat.XLSX
      ? await readXlsx(bytes, context)
      : await readDelimited(bytes, context, input.format);
  if (dataset.kind !== 'tables') {
    throw badTable();
  }
  return {
    table: dataset.tables.at(options.sheet - 1),
    hasLostFormatting: dataset.notes.includes(FileLossNote.FORMATTING),
  };
}

/**
 * A cell as a reader of the letter expects it: a day without its midnight, a time without a day, and the
 * 0.3 a sheet shows for a stored 0.30000000000000004.
 */
function letterText(cell: Cell): string {
  if (cell instanceof Date) {
    const [day = '', clock = ''] = cell.toISOString().slice(0, 19).split('T');
    const time = clock.replace(/:00$/u, '');
    if (cell.toISOString().startsWith(SHEET_TIME_DAY)) {
      return time;
    }
    return time === '00:00' ? day : `${day} ${time}`;
  }
  // invariant(wire): Excel keeps and shows 15 digits
  return typeof cell === 'number' ? String(Number(cell.toPrecision(15))) : String(cell ?? '');
}

/** Reads the table and refuses over the row limit; rows are never cut. */
export async function readMergeTable(
  input: FileJobInput,
  options: MergeTableOptions,
): Promise<MergeTable> {
  const { table, hasLostFormatting } = await readRaw(input, options);
  if (table === undefined || table.rows.length === 0) {
    throw new MailMergeError(FileErrorCode.UNSUPPORTED_SOURCE, MailMergeReason.NO_ROWS);
  }
  if (table.rows.length > options.values.maxRows) {
    throw overLimit('rows', table.rows.length, options.values.maxRows);
  }
  return {
    columns: table.columns,
    rows: table.rows.map((row) => row.map(letterText)),
    hasLostFormatting,
  };
}
