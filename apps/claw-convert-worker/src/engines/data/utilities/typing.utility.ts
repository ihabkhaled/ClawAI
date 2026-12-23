import { ISO_DATE_TEXT, SAFE_DIGITS, XLSX_FIRST_DAY } from '../data.constants';
import type { Cell, Table } from '../data.types';
import { RawNumber } from '../raw-number';
import { canonicalNumber, cellText } from './cell.utility';

/** `5.00` beside `19.99` is a price. Its text is kept, so the decimals stay visible. */
function priceOf(text: string, decimals: number): number | RawNumber | null {
  const [whole = '', fraction = '', ...rest] = text.split('.');
  const isWhole = canonicalNumber(whole) !== null || whole === '-0';
  const isUniform = !text.includes('.') || (fraction !== '' && fraction.length === decimals);
  const digits = `${whole}${fraction}`.replace('-', '').length;
  const isPrice = isWhole && isUniform && rest.length === 0 && !/\D/.test(fraction);
  return isPrice && digits <= SAFE_DIGITS ? (canonicalNumber(text) ?? new RawNumber(text)) : null;
}

/** An ISO day (and time) that a sheet can hold and that prints back as the same text. */
export function sheetDate(text: string): Date | null {
  if (!ISO_DATE_TEXT.test(text)) {
    return null;
  }
  const date = new Date(text.includes('T') ? `${text}Z` : text);
  const isHeld = !Number.isNaN(date.getTime()) && date.getTime() >= XLSX_FIRST_DAY;
  return isHeld && cellText(date) === text ? date : null;
}

function booleanOf(text: string): boolean | null {
  return text === 'true' || text === 'false' ? text === 'true' : null;
}

/** The one reading that fits every filled cell of the column, or null: then it stays text. */
function readingOf(texts: readonly string[], withDates: boolean): ((text: string) => Cell) | null {
  const decimals = texts.find((text) => text.includes('.'))?.split('.')[1]?.length ?? 0;
  const readings: ((text: string) => Cell)[] = [
    canonicalNumber,
    (text) => priceOf(text, decimals),
    booleanOf,
    ...(withDates ? [sheetDate] : []),
  ];
  return readings.find((read) => texts.every((text) => read(text) !== null)) ?? null;
}

function typeColumn(table: Table, column: number, withDates: boolean): void {
  const cells = table.rows
    .map((row) => row.at(column) ?? null)
    .filter((cell) => cell !== '' && cell !== null);
  const texts = cells.filter((cell) => typeof cell === 'string');
  if (texts.length === 0 || texts.length !== cells.length) {
    return;
  }
  const read = readingOf(texts, withDates);
  if (read === null) {
    return;
  }
  for (const row of table.rows) {
    const cell = row.at(column);
    if (typeof cell === 'string') {
      row.splice(column, 1, cell === '' ? null : read(cell));
    }
  }
}

/**
 * Gives text-only sources (CSV, XML) numbers, booleans and, where the output has them, dates: column
 * by column, only when every cell fits and no value changes.
 */
export function typeTables(tables: readonly Table[], withDates: boolean): Table[] {
  const copy = tables.map((table) => ({ ...table, rows: table.rows.map((row) => [...row]) }));
  for (const table of copy) {
    for (const column of table.columns.keys()) {
      typeColumn(table, column, withDates);
    }
  }
  return copy;
}
