import { XLSX_MAX_COLUMNS } from '../constants/office-edit.constants';
import { DATE_LIKE } from './calculate.constants';
import type { Criterion, Run, Scalar } from './calculate.types';
import type { Reference } from './operands';
import { compareNumbers, fitsPattern, hasDigit, isError, unknowable } from './values.utility';

/** A number, or digits stored as text. Any other text with a digit in it may be a day or an amount. */
function sameNumber(cell: Scalar, wanted: number, run: Run): boolean {
  if (typeof cell === 'string') {
    if (!/^\d{1,15}$/u.test(cell)) {
      return hasDigit(cell) ? unknowable() : false;
    }
    return Number(cell) === wanted;
  }
  return typeof cell === 'number' && compareNumbers(cell, wanted, run.arithmetic) === 0;
}

function numberCriterion(operator: string, wanted: number, run: Run): Criterion {
  if (operator === '' || operator === '=') {
    return (cell) => sameNumber(cell, wanted, run);
  }
  if (operator === '<>') {
    return (cell) => (isError(cell) ? unknowable() : !sameNumber(cell, wanted, run));
  }
  return (cell) => {
    if (typeof cell !== 'number') {
      return typeof cell === 'string' && hasDigit(cell) ? unknowable() : false;
    }
    const order = compareNumbers(cell, wanted, run.arithmetic);
    if (order === 0) {
      return operator.endsWith('=');
    }
    return operator.startsWith('<') ? order < 0 : order > 0;
  };
}

function textCriterion(operator: string, wanted: string, run: Run): Criterion {
  const isUnclear =
    /^(?:true|false)$/iu.test(wanted) ||
    wanted.startsWith('#') ||
    (hasDigit(wanted) && (!/\p{L}/u.test(wanted) || DATE_LIKE.test(wanted)));
  if (isUnclear || !['', '=', '<>'].includes(operator)) {
    return unknowable;
  }
  return (cell) => {
    const isOdd =
      typeof cell === 'boolean' ||
      (typeof cell === 'number' && hasDigit(wanted)) ||
      (isError(cell) && operator === '<>');
    if (isOdd) {
      return unknowable();
    }
    const isSame = typeof cell === 'string' && fitsPattern(cell, wanted, run.tick);
    return isSame === (operator !== '<>');
  };
}

/** `""`, `=` and `<>` alone: a blank cell, or a cell with something in it. */
function blankCriterion(operator: string): Criterion {
  if (operator === '') {
    return (cell) => cell === null || cell === '';
  }
  if (operator !== '=' && operator !== '<>') {
    return unknowable;
  }
  return (cell) => (cell === '' ? unknowable() : (cell === null) === (operator === '='));
}

/** The condition of a SUMIF or COUNTIF: a value, or a text such as `>5`, `<>done` or `tea*`. */
export function criterionOf(value: Scalar, run: Run): Criterion {
  if (typeof value === 'number' || value === null) {
    return numberCriterion('', Number(value), run);
  }
  if (isError(value)) {
    return unknowable;
  }
  if (typeof value === 'boolean') {
    return (cell) =>
      typeof cell === 'string' && /^(?:true|false)$/iu.test(cell) ? unknowable() : cell === value;
  }
  const [, operator = '', wanted = ''] = /^(<>|<=|>=|=|<|>)?(.*)$/su.exec(value) ?? [];
  if (wanted === '') {
    return blankCriterion(operator);
  }
  return /^-?\d{1,15}$/u.test(wanted)
    ? numberCriterion(operator, Number(wanted), run)
    : textCriterion(operator, wanted, run);
}

/**
 * The places where every condition holds. `ranges` line up cell by cell; `rows` has their values at each
 * place, and `blanks` counts the places where all of them are blank.
 */
export function matching(
  ranges: readonly Reference[],
  criteria: readonly Criterion[],
  run: Run,
): { rows: Scalar[][]; blanks: number } {
  const [first] = ranges;
  if (first === undefined) {
    return unknowable();
  }
  const places = new Map<number, Scalar[]>();
  for (const [index, range] of ranges.entries()) {
    if (range.columns !== first.columns || range.rows !== first.rows) {
      return unknowable();
    }
    for (const { column, row, value } of run.cellsIn(range)) {
      const place = (row - range.area.top) * XLSX_MAX_COLUMNS + column - range.area.left;
      let values = places.get(place);
      if (values === undefined) {
        run.hold(ranges.length);
        values = ranges.map((): Scalar => null);
      }
      values.splice(index, 1, value);
      places.set(place, values);
    }
  }
  const holds = (values: readonly Scalar[]): boolean =>
    criteria.every((criterion, index) => criterion(values.at(index) ?? null));
  const empty = first.columns * first.rows - places.size;
  return {
    rows: [...places.values()].filter((values) => holds(values)),
    blanks: empty > 0 && holds([]) ? empty : 0,
  };
}
