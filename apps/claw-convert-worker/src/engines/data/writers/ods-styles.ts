import { COLUMN_WIDTHS } from '../data.constants';
import type { Cell, Table } from '../data.types';
import { cellText } from '../utilities/cell.utility';
import { isRightToLeft, shownDecimals } from '../utilities/sheet-look.utility';

const DAY =
  '<number:year number:style="long"/><number:text>-</number:text><number:month number:style="long"/><number:text>-</number:text><number:day number:style="long"/>';
const CLOCK =
  '<number:hours number:style="long"/><number:text>:</number:text><number:minutes number:style="long"/><number:text>:</number:text><number:seconds number:style="long"/>';

const cellStyle = (name: string): string =>
  `<style:style style:name="${name}" style:family="table-cell" style:data-style-name="${name}-format"/>`;

const FIXED_STYLES = [
  '<style:style style:name="header" style:family="table-cell"><style:text-properties fo:font-weight="bold" style:font-weight-asian="bold" style:font-weight-complex="bold"/></style:style>',
  '<style:style style:name="left-to-right" style:family="table"><style:table-properties table:display="true" style:writing-mode="lr-tb"/></style:style>',
  '<style:style style:name="right-to-left" style:family="table"><style:table-properties table:display="true" style:writing-mode="rl-tb"/></style:style>',
  `<number:date-style style:name="day-format">${DAY}</number:date-style>`,
  `<number:date-style style:name="moment-format">${DAY}<number:text> </number:text>${CLOCK}</number:date-style>`,
  `<number:time-style style:name="clock-format">${CLOCK}</number:time-style>`,
  ...['day', 'moment', 'clock'].map((name) => cellStyle(name)),
].join('');

/** The look of a cell, or null for a plain one. Without it LibreOffice shows a day as 01/05/2024 00:00. */
export function styleOf(cell: Cell): string | null {
  if (cell instanceof Date) {
    const text = cellText(cell);
    if (/^\d\d:/.test(text)) {
      return 'clock';
    }
    return text.includes('T') ? 'moment' : 'day';
  }
  const decimals = shownDecimals(cell);
  return decimals > 0 ? `decimals-${String(decimals)}` : null;
}

export function tableStyleOf(table: Table): string {
  return isRightToLeft(table) ? 'right-to-left' : 'left-to-right';
}

export function widthStyleOf(width: number): string {
  return `width-${String(width)}`;
}

function decimalStyle(decimals: number): string {
  const name = `decimals-${String(decimals)}`;
  return `<number:number-style style:name="${name}-format"><number:number number:min-integer-digits="1" number:decimal-places="${String(decimals)}" number:min-decimal-places="${String(decimals)}"/></number:number-style>${cellStyle(name)}`;
}

/** Every style the tables use, for `office:automatic-styles`. */
export function odsStyles(tables: readonly Table[]): string {
  const decimals = new Set<number>();
  for (const row of tables.flatMap((table) => table.rows)) {
    for (const cell of row) {
      decimals.add(shownDecimals(cell));
    }
  }
  decimals.delete(0);
  const widths = Array.from({ length: COLUMN_WIDTHS.max + 1 }, (_, width) => width)
    .slice(COLUMN_WIDTHS.min)
    // invariant(unit): one character of the default font is 0.2 centimetres wide
    .map(
      (width) =>
        `<style:style style:name="${widthStyleOf(width)}" style:family="table-column"><style:table-column-properties style:column-width="${(width * 0.2).toFixed(1)}cm"/></style:style>`,
    );
  return [FIXED_STYLES, ...widths, ...[...decimals].map((count) => decimalStyle(count))].join('');
}
