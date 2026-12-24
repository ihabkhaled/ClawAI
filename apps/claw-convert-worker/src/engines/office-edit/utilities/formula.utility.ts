import { FileErrorCode } from '@claw/shared-types';

import {
  SAFE_FORMULA_FUNCTIONS,
  XLSX_MAX_COLUMNS,
  XLSX_MAX_ROWS,
} from '../constants/office-edit.constants';
import { EditReason } from '../enums/office-edit.enum';
import { OfficeEditError } from '../errors/office-edit.error';

/** How many arguments a listed function takes; one without a row here takes any number. */
function arityOf(name: string): readonly [number, number] {
  // invariant(wire): argument counts of the Excel functions in SAFE_FORMULA_FUNCTIONS
  const byArity = new Map<string, readonly [number, number]>([
    ['TODAY', [0, 0]],
    ['ABS NOT LEN TRIM UPPER LOWER', [1, 1]],
    ['LEFT RIGHT', [1, 2]],
    ['ROUND ROUNDUP ROUNDDOWN IFERROR COUNTIF', [2, 2]],
    ['IF SUMIF AVERAGEIF MATCH', [2, 3]],
    ['INDEX', [2, 4]],
    ['COUNTIFS', [2, 254]],
    ['MID', [3, 3]],
    ['VLOOKUP', [3, 4]],
    ['SUMIFS', [3, 255]],
    ['SUM SUMPRODUCT AVERAGE MIN MAX COUNT COUNTA AND OR CONCATENATE', [1, 255]],
  ]);
  const row = [...byArity].find(([names]) => names.split(' ').includes(name));
  return row?.[1] ?? [0, 255];
}

/** `$AB$12`, inside the sheet. */
function isReference(token: string | undefined): boolean {
  const [, letters = '', digits = ''] = /^\$?([A-Z]{1,3})\$?(\d{1,7})$/u.exec(token ?? '') ?? [];
  const column = [...letters].reduce((sum, letter) => sum * 26 + (letter.charCodeAt(0) - 64), 0);
  const row = Number(digits);
  return column >= 1 && column <= XLSX_MAX_COLUMNS && row >= 1 && row <= XLSX_MAX_ROWS;
}

/** The parts of a formula, spaces left out; null when something in it is no part of a formula. */
function tokensOf(body: string): string[] | null {
  // The plan schema caps a formula at 1000 characters, and no two branches start the same way.
  const token =
    // oxlint-disable-next-line security/detect-unsafe-regex
    /\s+|"(?:[^"]|"")*"|(?:\d+(?:\.\d*)?|\.\d+)(?:E\d+)?|\$?[A-Z]{1,3}\$?\d+|[A-Z]+\(?|<>|<=|>=|[%&()*+,/:<=>^-]/giuy;
  const tokens: string[] = [];
  let end = 0;
  for (let match = token.exec(body); match !== null; match = token.exec(body)) {
    end = token.lastIndex;
    tokens.push(...(match[0].trim() === '' ? [] : [match[0].toUpperCase()]));
  }
  return end === body.length ? tokens : null;
}

/** Whether Excel could read the formula: operators between operands, closed brackets, arguments. */
function isWellFormed(body: string): boolean {
  const tokens = tokensOf(body) ?? [];
  let at = 0;
  const next = (...wanted: string[]): boolean => {
    const found = wanted.includes(tokens.at(at) ?? '');
    at += found ? 1 : 0;
    return found;
  };
  const args = (): number => {
    if (next(')')) {
      return 0;
    }
    for (let count = 1; at < tokens.length; count += 1) {
      // An argument may be left empty: IF(A1,,1).
      const isEmpty = [',', ')'].includes(tokens.at(at) ?? '');
      if (!isEmpty && !expression()) {
        break;
      }
      if (next(')')) {
        return count;
      }
      if (!next(',')) {
        break;
      }
    }
    return -1;
  };
  const operand = (): boolean => {
    const part = tokens.at(at) ?? '';
    at += 1;
    if (part === '(') {
      return expression() && next(')');
    }
    if (part.endsWith('(')) {
      const [least, most] = arityOf(part.slice(0, -1));
      const count = args();
      return count >= least && count <= most;
    }
    if (isReference(part) && next(':')) {
      at += 1;
      return isReference(tokens.at(at - 1));
    }
    return isReference(part) || /^["\d.]/u.test(part) || part === 'TRUE' || part === 'FALSE';
  };
  const signed = (): boolean => {
    while (next('+', '-'));
    const isRead = operand();
    while (next('%'));
    return isRead;
  };
  function expression(): boolean {
    let isRead = signed();
    while (isRead && next('+', '-', '*', '/', '^', '&', '=', '<', '>', '<>', '<=', '>=')) {
      isRead = signed();
    }
    return isRead;
  }
  return expression() && at === tokens.length;
}

/**
 * A new formula may use same-sheet references, numbers, plain strings, operators and listed
 * functions. No other sheet, workbook, name, pipe or function gets through, and neither does one Excel
 * could not read: it would open the file as damaged. Returns it without `=`.
 */
export function safeFormula(formula: string): string {
  const body = formula.startsWith('=') ? formula.slice(1) : formula;
  const rest = body
    .replaceAll(/"[^"]*"/gu, '0')
    .replaceAll(/([A-Za-z]+)\(/gu, (whole, name: string) =>
      SAFE_FORMULA_FUNCTIONS.has(name.toUpperCase()) ? '(' : whole,
    )
    .replaceAll(/\$?[A-Z]{1,3}\$?\d{1,7}/gu, '0')
    .replaceAll(/TRUE|FALSE/gu, '0');
  if (body === '' || !/^[\d\s%&()*+,./:<=>^-]*$/u.test(rest)) {
    throw new OfficeEditError(FileErrorCode.REFUSED_UNSAFE, EditReason.UNSAFE_FORMULA);
  }
  if (!isWellFormed(body)) {
    throw new OfficeEditError(FileErrorCode.CONVERSION_FAILED, EditReason.BAD_PLAN);
  }
  return body;
}
