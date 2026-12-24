import { TomlDate } from 'smol-toml';

import {
  AMOUNT,
  AMOUNT_MAX_CHARS,
  CURRENCY_CODES,
  DECIMAL_TEXT,
  GROUPED,
} from '../amount.constants';
import type { DecimalMark } from '../amount.types';
import { NUMBER_PATTERN, SAFE_DIGITS, SHEET_TIME_DAY } from '../data.constants';
import type { Cell, DataContext, Table } from '../data.types';
import { RawNumber } from '../raw-number';
import { assertWithin } from './limits.utility';

/**
 * A sheet's date has no time zone, so none is written: a day, a day with its time, or a time of day.
 * A TOML date spells itself, zone included.
 */
function dateText(date: Date): string {
  const iso = date.toISOString().replace('.000', '');
  if (date instanceof TomlDate) {
    return iso;
  }
  if (iso.startsWith(SHEET_TIME_DAY)) {
    return iso.slice(SHEET_TIME_DAY.length, -1);
  }
  return iso.endsWith('T00:00:00Z') ? iso.slice(0, 10) : iso.slice(0, -1);
}

/** The text of a cell, exactly. */
export function cellText(cell: Cell): string {
  if (cell === null) {
    return '';
  }
  return cell instanceof Date ? dateText(cell) : String(cell);
}

/** A number only when nothing is lost: leading zeros, "1.50" and long ids stay text. */
export function canonicalNumber(text: string): number | null {
  if (!NUMBER_PATTERN.test(text)) {
    return null;
  }
  const value = Number(text);
  return String(value) === text ? value : null;
}

/** True for text that every reader takes as a number, so it can neither be a formula nor be junk. */
export function isDecimalText(text: string): boolean {
  return DECIMAL_TEXT.test(text);
}

/** One spelling of digits, signs and spaces: Arabic digits, full width, no-break spaces, bidi marks. */
export function plainText(text: string): string {
  return text
    .normalize('NFKC')
    .replaceAll(/\p{Bidi_Control}/gu, '')
    .replaceAll(/[\u0660-\u0669\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) & 0xf))
    .replaceAll('\u066B', '.')
    .replaceAll('\u066C', ',')
    .replaceAll('\u2212', '-')
    .replaceAll('\u2019', "'")
    .trim();
}

function isCurrency(unit: string | undefined): boolean {
  return unit === undefined || !/^[a-z]{3}$/i.test(unit) || CURRENCY_CODES.has(unit.toUpperCase());
}

/** `$5,000`, `1.200,50 EUR`, `(300)`, `12%`: the number written, or null when it is not one. */
function amountOf(text: string, decimal: DecimalMark): number | null {
  if (text.length > AMOUNT_MAX_CHARS) {
    return null;
  }
  const plain = plainText(text);
  const bracketed = plain.startsWith('(') && plain.endsWith(')');
  const match = AMOUNT.exec(bracketed ? plain.slice(1, -1).trim() : plain);
  if (match === null || !isCurrency(match[2]) || !isCurrency(match[6])) {
    return null;
  }
  const parts = (match[4] ?? '').trim().split(decimal);
  const [whole = '', fraction = ''] = parts;
  if (parts.length > 2 || /\D/.test(fraction) || (/\D/.test(whole) && !GROUPED.test(whole))) {
    return null;
  }
  const digits = `${whole.replaceAll(/\D/g, '')}.${fraction}`;
  const value = Number(`0${digits}0${match[5] ?? ''}`);
  const negative = bracketed || [match[1], match[3], match[7]].includes('-');
  return Number.isFinite(value) ? value * (negative ? -1 : 1) : null;
}

function numberOf(cell: Cell, decimal: DecimalMark): number | null {
  if (typeof cell === 'string') {
    return amountOf(cell, decimal);
  }
  const value = cell instanceof RawNumber ? Number(cell.text) : cell;
  return typeof value === 'number' && !Number.isNaN(value) ? value : null;
}

/**
 * The numbers people wrote in one column; null where there is none. The whole column decides whether
 * a comma or a dot is the decimal mark. When nothing tells, the dot is: `1,200` is 1200.
 */
export function readNumbers(cells: readonly Cell[]): (number | null)[] {
  const read = (decimal: DecimalMark): (number | null)[] =>
    cells.map((cell) => numberOf(cell, decimal));
  const count = (numbers: readonly (number | null)[]): number =>
    numbers.filter((value) => value !== null).length;
  const dot = read('.');
  if (count(dot) === cells.length) {
    return dot;
  }
  const comma = read(',');
  return count(comma) > count(dot) ? comma : dot;
}

/** The number a kept text stands for, or null when a JavaScript number would lose digits. */
export function exactNumber(raw: RawNumber): number | null {
  const [mantissa = ''] = raw.text.split(/e/i);
  const digits = mantissa.replaceAll(/\D/g, '').replace(/^0+/, '');
  const value = Number(raw.text);
  return digits.length <= SAFE_DIGITS && Number.isFinite(value) ? value : null;
}

/** For values a binary source gives us: a big integer keeps its digits. */
export function fromBigInt(value: bigint): number | RawNumber {
  const small = Number(value);
  return Number.isSafeInteger(small) ? small : new RawNumber(value.toString());
}

/** Unique, non-empty header names; a repeated one gets a number. */
export function uniqueNames(names: readonly string[], fallback: string): string[] {
  const seen = new Set<string>();
  // Where each name's numbering stopped: one name repeated n times must not cost n * n lookups.
  const copies = new Map<string, number>();
  return names.map((name, index) => {
    const base = name === '' ? `${fallback}_${String(index + 1)}` : name;
    let candidate = base;
    let copy = copies.get(base) ?? 1;
    while (seen.has(candidate)) {
      copy += 1;
      candidate = `${base}_${String(copy)}`;
    }
    copies.set(base, copy);
    seen.add(candidate);
    return candidate;
  });
}

export function isEmptyRow(row: readonly Cell[]): boolean {
  return row.every((cell) => cell === null || cell === '');
}

/**
 * First row is the header; blank rows are dropped, short rows padded, extra cells get a column. One
 * wide row widens all of them, so with a context the padded size is checked before it is built.
 */
export function tableFromRows(
  name: string,
  raw: readonly (readonly Cell[])[],
  context?: DataContext,
): Table {
  const rows = raw.filter((row) => !isEmptyRow(row));
  const [header = [], ...body] = rows;
  const width = rows.reduce((most, row) => Math.max(most, row.length), 0);
  if (context !== undefined) {
    assertWithin('columns', width, context.values.maxColumns);
    assertWithin('cells', width * rows.length, context.values.maxCells);
  }
  const names = Array.from({ length: width }, (_, index) => cellText(header.at(index) ?? null));
  return {
    name,
    columns: uniqueNames(names, 'column'),
    rows: body.map((row) => Array.from({ length: width }, (_, index) => row.at(index) ?? null)),
  };
}
