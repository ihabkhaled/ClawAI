import {
  XLSX_COLUMN_LETTERS,
  XLSX_FORMULA_RESULTS,
  XLSX_PLAIN_FORMULA,
} from '../constants/xlsx.constants';
import type { SheetSpec } from '../types/office-document.types';
import { parseLocaleNumber } from './locale-number.utility';

export function isPlainFormula(value: string): boolean {
  return XLSX_PLAIN_FORMULA.test(value);
}

/** A cell address as zero-based column and row. */
function placeOf(ref: string): { column: number; row: number } {
  const letters = ref.replace(/\d+$/u, '');
  const column = [...letters].reduce(
    (sum, letter) => sum * XLSX_COLUMN_LETTERS + (letter.charCodeAt(0) - 'A'.charCodeAt(0) + 1),
    0,
  );
  return { column: column - 1, row: Number(ref.slice(letters.length)) - 1 };
}

/**
 * The formula and the result it has now, for a viewer that does not calculate. Null when it is not
 * one of the plain ones, or its range is backwards, leaves the sheet or holds its own cell: it then
 * stays text. `budget` is the cells the workbook may still read: a range past it stays text too.
 */
export function formulaCell(
  value: string,
  at: { column: number; row: number },
  rows: string[][],
  marks: (string | null)[],
  budget: { cells: number },
): { formula: string; result: string } | null {
  const parts = XLSX_PLAIN_FORMULA.exec(value)?.groups;
  if (parts === undefined) {
    return null;
  }
  const from = placeOf(parts['from'] ?? '');
  const to = placeOf(parts['to'] ?? '');
  const holdsItself =
    at.column >= from.column && at.column <= to.column && at.row >= from.row && at.row <= to.row;
  if (from.column > to.column || from.row > to.row || to.row >= rows.length || holdsItself) {
    return null;
  }
  const cells = (to.row - from.row + 1) * (to.column - from.column + 1);
  if (cells > budget.cells) {
    return null;
  }
  budget.cells -= cells;
  const numbers = rows.slice(from.row, to.row + 1).flatMap((row) =>
    row.slice(from.column, to.column + 1).flatMap((cell, index) => {
      const number = parseLocaleNumber(cell, marks.at(from.column + index) ?? null);
      return number === null ? [] : [Number(number)];
    }),
  );
  const result = XLSX_FORMULA_RESULTS.get(parts['name'] ?? '')?.(numbers) ?? 0;
  // Fifteen digits, as Excel keeps: 0.1 + 0.2 reads 0.3.
  return { formula: value.slice(1), result: String(Number(result.toPrecision(15))) };
}

/** The rows a filter covers: a total at the bottom stays out, so sorting leaves it where it is. */
export function filterRowCount({ rows }: SheetSpec): number {
  let count = rows.length;
  while (count > 1 && (rows[count - 1] ?? []).some(isPlainFormula)) {
    count -= 1;
  }
  return count;
}

/**
 * A table of totals written apart from the rows it adds up ("## Total" under "## Expenses") belongs
 * under them: on a sheet of its own its formula counts the wrong cells.
 */
export function isTotalsOf(totals: SheetSpec, above: SheetSpec): boolean {
  const [header = [], ...body] = totals.rows;
  const over = above.rows[0] ?? [];
  return (
    totals.hasHeader &&
    above.hasHeader &&
    body.length > 0 &&
    header.length === over.length &&
    header.every((cell, index) => cell.toLowerCase() === over.at(index)?.toLowerCase()) &&
    body.every((row) => row.some(isPlainFormula))
  );
}
