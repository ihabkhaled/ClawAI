import { RoundingMode } from './calculate.enum';
import type { FormulaFunction } from './calculate.types';
import {
  absolute,
  cased,
  choose,
  concat,
  concatenate,
  ifError,
  left,
  lengthOf,
  lookUp,
  match,
  middle,
  not,
  overText,
  pick,
  right,
  rounding,
  trim,
} from './functions.utility';
import {
  average,
  averageIf,
  countFilled,
  countIfs,
  countNumbers,
  extreme,
  overConditions,
  sum,
  sumIf,
  sumProduct,
} from './totals.utility';
import { unknowable } from './values.utility';

/** With another number of arguments no program would have saved the formula. */
function taking(least: number, most: number, work: FormulaFunction): FormulaFunction {
  return (args, run, evaluate) =>
    args.length < least || args.length > most ? unknowable() : work(args, run, evaluate);
}

// invariant(wire): the most arguments an Excel function takes
const ANY = 255;

/**
 * Every function a result is worked out for. Any other one leaves its cell, and what reads it, without a
 * saved result.
 */
export const FUNCTIONS: ReadonlyMap<string, FormulaFunction> = new Map([
  ['SUM', taking(1, ANY, sum())],
  ['AVERAGE', taking(1, ANY, average())],
  ['MIN', taking(1, ANY, extreme(Math.min))],
  ['MAX', taking(1, ANY, extreme(Math.max))],
  ['COUNT', taking(1, ANY, countNumbers())],
  ['COUNTA', taking(1, ANY, countFilled())],
  ['SUMIF', taking(2, 3, sumIf(false))],
  ['SUMIFS', taking(3, ANY, sumIf(true))],
  ['COUNTIF', taking(2, 2, countIfs)],
  ['COUNTIFS', taking(2, ANY, countIfs)],
  ['AVERAGEIF', taking(2, 3, averageIf(false))],
  ['AVERAGEIFS', taking(3, ANY, averageIf(true))],
  ['SUMPRODUCT', taking(1, ANY, sumProduct)],
  ['ROUND', taking(2, 2, rounding(RoundingMode.NEAREST))],
  ['ROUNDUP', taking(2, 2, rounding(RoundingMode.AWAY))],
  ['ROUNDDOWN', taking(2, 2, rounding(RoundingMode.TOWARDS_ZERO))],
  ['ABS', taking(1, 1, absolute)],
  ['IF', taking(2, 3, choose)],
  ['IFERROR', taking(2, 2, ifError)],
  [
    'AND',
    taking(
      1,
      ANY,
      overConditions((values) => values.every(Boolean)),
    ),
  ],
  [
    'OR',
    taking(
      1,
      ANY,
      overConditions((values) => values.some(Boolean)),
    ),
  ],
  ['NOT', taking(1, 1, not)],
  ['LEFT', taking(1, 2, overText(left))],
  ['RIGHT', taking(1, 2, overText(right))],
  ['MID', taking(3, 3, overText(middle))],
  ['LEN', taking(1, 1, overText(lengthOf))],
  ['TRIM', taking(1, 1, overText(trim))],
  ['UPPER', taking(1, 1, overText(cased((text) => text.toUpperCase())))],
  ['LOWER', taking(1, 1, overText(cased((text) => text.toLowerCase())))],
  ['CONCAT', taking(1, ANY, concat)],
  ['CONCATENATE', taking(1, ANY, concatenate)],
  ['VLOOKUP', taking(4, 4, lookUp)],
  ['MATCH', taking(3, 3, match)],
  ['INDEX', taking(2, 3, pick)],
]);
