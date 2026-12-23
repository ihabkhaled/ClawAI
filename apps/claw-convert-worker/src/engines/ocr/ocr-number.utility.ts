import { plainText, readNumbers } from '../data/utilities/cell.utility';
import { LEADING_ZERO, NUMBER_CELL, SHEET_DIGITS } from './ocr.constants';
import type { OcrTable } from './ocr.types';

/** The digits of a cell that is a number and nothing else; codes and long identifiers stay text. */
function digitsOf(text: string): string | null {
  const plain = plainText(text);
  const isNumber =
    NUMBER_CELL.test(plain) &&
    !LEADING_ZERO.test(plain) &&
    plain.replaceAll(/\D/gu, '').length <= SHEET_DIGITS;
  return isNumber ? plain : null;
}

/**
 * The number in every cell, null where there is none: `1,200.00`, `1.200,50` and Arabic digits are
 * numbers. The whole column decides which mark is the decimal one.
 */
export function tableNumbers({ rows }: OcrTable): (number | null)[][] {
  const width = rows.reduce((most, row) => Math.max(most, row.length), 0);
  const columns = Array.from({ length: width }, (_, column) =>
    readNumbers(rows.map((row) => digitsOf(row.at(column)?.text ?? ''))),
  );
  return rows.map((row, line) => row.map((_, column) => columns.at(column)?.at(line) ?? null));
}
