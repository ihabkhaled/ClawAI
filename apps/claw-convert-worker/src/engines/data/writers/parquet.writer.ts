import { parquetWriteBuffer } from 'hyparquet-writer';

import { PARQUET_INT_PATTERN, SHEET_TIME_DAY } from '../data.constants';
import type { Cell, DataDocument, WrittenDocument } from '../data.types';
import { RawNumber } from '../raw-number';
import { cellText, exactNumber } from '../utilities/cell.utility';

function isWhole(cell: Cell): boolean {
  return cell instanceof RawNumber
    ? PARQUET_INT_PATTERN.test(cell.text)
    : typeof cell === 'number' && Number.isSafeInteger(cell);
}

/** One Parquet type per column; anything mixed is text. */
function columnOf(name: string, cells: readonly Cell[]): unknown {
  const present = cells.filter((cell) => cell !== null);
  const all = (test: (cell: Cell) => boolean): boolean =>
    present.length > 0 && present.every((cell) => test(cell));
  if (all(isWhole)) {
    const data = cells.map((cell) => (cell === null ? null : BigInt(String(cell))));
    return { name, data, type: 'INT64' };
  }
  const doubleOf = (cell: Cell): Cell => (cell instanceof RawNumber ? exactNumber(cell) : cell);
  if (all((cell) => typeof doubleOf(cell) === 'number')) {
    return { name, data: cells.map((cell) => doubleOf(cell)), type: 'DOUBLE' };
  }
  if (all((cell) => typeof cell === 'boolean')) {
    return { name, data: cells, type: 'BOOLEAN' };
  }
  if (all((cell) => cell instanceof Date && !cell.toISOString().startsWith(SHEET_TIME_DAY))) {
    return { name, data: cells, type: 'TIMESTAMP' };
  }
  const data = cells.map((cell) => (cell === null ? null : cellText(cell)));
  return { name, data, type: 'STRING' };
}

export function writeParquet(document: DataDocument): Promise<WrittenDocument> {
  const table = 'tables' in document.content ? document.content.tables[0] : undefined;
  const columnData = (table?.columns ?? []).map((name, index) =>
    columnOf(name, table?.rows.map((row) => row.at(index) ?? null) ?? []),
  );
  const buffer = parquetWriteBuffer({
    columnData: columnData as Parameters<typeof parquetWriteBuffer>[0]['columnData'],
  });
  return Promise.resolve({ bytes: Buffer.from(buffer), notes: [] });
}
