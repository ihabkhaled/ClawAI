import writeXlsxFile from 'write-excel-file/node';

import {
  CONTROL_CHARS,
  SHEET_TIME_DAY,
  XLSX_FIRST_DAY,
  XLSX_MAX_CELL_CHARS,
  XLSX_MAX_COLUMNS,
  XLSX_MAX_ROWS,
} from '../data.constants';
import type { Cell, DataDocument, Table, WrittenDocument } from '../data.types';
import { RawNumber } from '../raw-number';
import { cellText, exactNumber } from '../utilities/cell.utility';
import { assertWithin } from '../utilities/limits.utility';
import {
  columnWidths,
  isRightToLeft,
  linesLook,
  shownDecimals,
} from '../utilities/sheet-look.utility';
import { sheetNames } from '../utilities/sheet-name.utility';

/** How a date is shown, or null for a day before a sheet's calendar starts: that one stays text. */
function dateFormat(date: Date): string | null {
  if (date.toISOString().startsWith(SHEET_TIME_DAY)) {
    return 'hh:mm:ss';
  }
  if (date.getTime() < XLSX_FIRST_DAY) {
    return null;
  }
  return cellText(date).includes('T') ? 'yyyy-mm-dd hh:mm:ss' : 'yyyy-mm-dd';
}

/** Text stays text: nothing is ever written as a formula. */
function xlsxCell(cell: Cell): unknown {
  if (typeof cell === 'number' && Number.isFinite(cell)) {
    return { value: cell, type: Number };
  }
  if (typeof cell === 'boolean') {
    return { value: cell, type: Boolean };
  }
  const format = cell instanceof Date ? dateFormat(cell) : null;
  if (format !== null) {
    return { value: cell, type: Date, format };
  }
  const exact = cell instanceof RawNumber ? exactNumber(cell) : null;
  if (cell instanceof RawNumber && exact !== null) {
    const decimals = shownDecimals(cell);
    const shown = decimals > 0 ? { format: `0.${'0'.repeat(decimals)}` } : {};
    return { value: exact, type: Number, ...shown };
  }
  const value = cellText(cell).replaceAll(CONTROL_CHARS, '');
  assertWithin('cellChars', value.length, XLSX_MAX_CELL_CHARS);
  const look = value.includes('\n') ? linesLook(value) : null;
  return value === '' ? null : { value, type: String, ...look };
}

function sheetOf(table: Table, sheet: string): unknown {
  assertWithin('rows', table.rows.length + 1, XLSX_MAX_ROWS);
  assertWithin('columns', table.columns.length, XLSX_MAX_COLUMNS);
  const header = table.columns.map((column) => ({
    value: column.replaceAll(CONTROL_CHARS, ''),
    type: String,
    fontWeight: 'bold',
  }));
  return {
    sheet,
    data: [header, ...table.rows.map((row) => row.map((cell) => xlsxCell(cell)))],
    columns: columnWidths(table).map((width) => ({ width })),
    stickyRowsCount: 1,
    rightToLeft: isRightToLeft(table),
  };
}

export async function writeXlsx(document: DataDocument): Promise<WrittenDocument> {
  const tables = 'tables' in document.content ? document.content.tables : [];
  const names = sheetNames(tables.map((table) => table.name));
  const sheets = tables.map((table, index) => sheetOf(table, names.at(index) ?? ''));
  const bytes = await writeXlsxFile(sheets as Parameters<typeof writeXlsxFile>[0]).toBuffer();
  return { bytes, notes: [] };
}
