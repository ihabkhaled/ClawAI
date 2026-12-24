import { COLUMN_WIDTHS, ROW_HEIGHTS, RTL_PATTERN } from '../data.constants';
import type { Cell, Table } from '../data.types';
import { RawNumber } from '../raw-number';
import { cellText } from './cell.utility';

function longestLine(text: string): number {
  return text.includes('\n')
    ? text.split('\n').reduce((most, line) => Math.max(most, line.length), 0)
    : text.length;
}

/** Characters each column needs to be read: a date in a narrow column shows as ####. */
export function columnWidths(table: Table): number[] {
  return table.columns.map((column, index) => {
    const longest = table.rows.reduce(
      (most, row) => Math.max(most, longestLine(cellText(row.at(index) ?? null))),
      column.length,
    );
    return Math.min(Math.max(longest + 2, COLUMN_WIDTHS.min), COLUMN_WIDTHS.max);
  });
}

/** A cell of several lines wraps and says how tall it is; else its second line covers the next row. */
export function linesLook(text: string): { wrap: true; height: number } | null {
  const lines = text
    .split('\n')
    .reduce((sum, line) => sum + Math.max(Math.ceil(line.length / COLUMN_WIDTHS.max), 1), 0);
  return lines > 1
    ? { wrap: true, height: Math.min(lines * ROW_HEIGHTS.line, ROW_HEIGHTS.max) }
    : null;
}

/** Decimals a kept number is shown with: `5.00` is a price. */
export function shownDecimals(cell: Cell): number {
  return cell instanceof RawNumber ? (cell.text.split('.')[1]?.length ?? 0) : 0;
}

export function isRightToLeft(table: Table): boolean {
  return RTL_PATTERN.test(table.columns.join(''));
}
