import { FileErrorCode, FileFormat } from '@claw/shared-types';

import { DataError } from '../data.error';
import { DATA_READERS } from '../data.formats';
import type { DataContext, DataDocument, Dataset, Table } from '../data.types';
import { isEmptyRow } from './cell.utility';
import { isRecord } from './tree.utility';

function failed(check: string): DataError {
  return new DataError(FileErrorCode.VERIFY_FAILED, { check });
}

/** Statements in a script, ignoring everything inside quotes. */
function countStatements(text: string): number {
  return text.replaceAll(/'[^']*'|"[^"]*"/g, '').split(';').length - 1;
}

function shape(tables: readonly Table[]): string {
  return tables
    .map((table) => {
      const rows = table.rows.filter((row) => !isEmptyRow(row)).length;
      return `${String(table.columns.length)}x${String(rows)}`;
    })
    .join(',');
}

/** Records of a list, or of an object of lists (several tables, or TOML's `rows`). */
function recordCount(dataset: Dataset): number {
  if (dataset.kind === 'tables') {
    return -1;
  }
  const { tree } = dataset;
  if (Array.isArray(tree)) {
    return tree.length;
  }
  const lists = isRecord(tree) ? Object.values(tree) : [];
  return lists.reduce<number>((sum, list) => sum + (Array.isArray(list) ? list.length : 0), 0);
}

function assertMatches(document: DataDocument, dataset: Dataset, format: FileFormat): void {
  if (!('tables' in document.content)) {
    return;
  }
  const { tables } = document.content;
  if (dataset.kind === 'tables') {
    if (shape(dataset.tables) !== shape(tables)) {
      throw failed('counts');
    }
    return;
  }
  const rows = tables.reduce((sum, table) => sum + table.rows.length, 0);
  // XML has no lists: a well-formed reparse is the check there.
  if (format !== FileFormat.XML && recordCount(dataset) !== rows) {
    throw failed('counts');
  }
}

/** Every output is reopened before it is reported: it must parse and hold what went in. */
export async function verifyDocument(
  document: DataDocument,
  bytes: Buffer,
  format: FileFormat,
  context: DataContext,
): Promise<void> {
  if (format === FileFormat.SQL) {
    const tables = 'tables' in document.content ? document.content.tables : [];
    const expected = tables.reduce((sum, table) => sum + table.rows.length + 1, 0);
    if (countStatements(bytes.toString('utf8')) !== expected) {
      throw failed('statements');
    }
    return;
  }
  const read = DATA_READERS.get(format);
  if (read === undefined) {
    throw failed('reader');
  }
  // Our own output is read without the input limits: a wrapped document is a little larger.
  const relaxed: DataContext = {
    maxEntries: context.maxEntries,
    values: {
      ...context.values,
      maxCells: Number.MAX_SAFE_INTEGER,
      maxDepth: context.values.maxDepth + 4,
      maxInflatedBytes: Number.MAX_SAFE_INTEGER,
    },
  };
  const dataset = await read(bytes, relaxed, format).catch(() => {
    throw failed('reopen');
  });
  assertMatches(document, dataset, format);
}
