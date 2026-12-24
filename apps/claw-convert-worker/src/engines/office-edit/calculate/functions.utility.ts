import { DIGITS, UNEVEN_LETTERS } from './calculate.constants';
import { Arithmetic, CellError, NodeKind, type RoundingMode } from './calculate.enum';
import type {
  Args,
  Evaluate,
  FormulaFunction,
  FormulaNode,
  Operand,
  Run,
  Scalar,
} from './calculate.types';
import { single } from './operate.utility';
import { type FormulaError, Reference } from './operands';
import {
  compareNumbers,
  failure,
  fitsPattern,
  isError,
  isPaired,
  roundTo,
  textOf,
  toCondition,
  toNumber,
  toText,
  unknowable,
} from './values.utility';

function valueOf(node: FormulaNode | undefined, run: Run, evaluate: Evaluate): Scalar {
  return node === undefined ? unknowable() : single(evaluate(node, run), run);
}

/** IF. Only the branch that is chosen is looked at, as in Excel. */
export function choose([condition, yes, no]: Args, run: Run, evaluate: Evaluate): Operand {
  const isMet = toCondition(valueOf(condition, run, evaluate));
  if (isError(isMet)) {
    return isMet;
  }
  const branch = isMet ? yes : no;
  return branch === undefined ? false : evaluate(branch, run);
}

export function ifError([node, instead]: Args, run: Run, evaluate: Evaluate): Scalar {
  const value = valueOf(node, run, evaluate);
  // A blank cell becomes 0 or an empty text: the documentation and the program differ.
  return (isError(value) ? valueOf(instead, run, evaluate) : value) ?? unknowable();
}

export function not([node]: Args, run: Run, evaluate: Evaluate): Scalar {
  const value = toCondition(valueOf(node, run, evaluate));
  return isError(value) ? value : !value;
}

export function absolute([node]: Args, run: Run, evaluate: Evaluate): Scalar {
  const value = toNumber(valueOf(node, run, evaluate));
  return isError(value) ? value : Math.abs(value);
}

/** An argument cut to a whole number. One that is only nearly whole is cut differently here and there. */
function wholeOf(
  node: FormulaNode | undefined,
  run: Run,
  evaluate: Evaluate,
): number | FormulaError {
  const value = toNumber(valueOf(node, run, evaluate));
  if (isError(value)) {
    return value;
  }
  const near = Number(value.toPrecision(DIGITS));
  return Math.trunc(near) === Math.trunc(value) ? Math.trunc(value) : unknowable();
}

export function rounding(mode: RoundingMode): FormulaFunction {
  return ([node, places], run, evaluate) => {
    const value = toNumber(valueOf(node, run, evaluate));
    const digits = wholeOf(places, run, evaluate);
    if (isError(value) || isError(digits)) {
      return isError(value) ? value : digits;
    }
    return roundTo(value, digits, mode);
  };
}

/** A function of one text and some whole numbers. */
export function overText(work: (text: string, numbers: number[]) => Scalar): FormulaFunction {
  return ([node, ...rest], run, evaluate) => {
    const text = toText(valueOf(node, run, evaluate));
    if (isError(text)) {
      return text;
    }
    const numbers = rest.map((argument) =>
      argument.kind === NodeKind.MISSING ? unknowable() : wholeOf(argument, run, evaluate),
    );
    return numbers.find((number) => isError(number)) ?? work(text, numbers.map(Number));
  };
}

function cut(text: string, numbers: number[], work: () => string): Scalar {
  if (numbers.some((number) => number < 0)) {
    return failure(CellError.VALUE);
  }
  return isPaired(text) ? unknowable() : work();
}

export function left(text: string, [length = 1]: number[]): Scalar {
  return cut(text, [length], () => text.slice(0, length));
}

export function right(text: string, [length = 1]: number[]): Scalar {
  return cut(text, [length], () => text.slice(Math.max(text.length - length, 0)));
}

export function middle(text: string, [start = 1, length = 0]: number[]): Scalar {
  // The first letter is 1, not 0.
  return cut(text, [start - 1, length], () => text.slice(start - 1, start - 1 + length));
}

export function lengthOf(text: string): Scalar {
  return isPaired(text) ? unknowable() : text.length;
}

/** Plain spaces only, as in Excel. */
export function trim(text: string): Scalar {
  const words = text.split(' ').filter((word) => word !== '');
  return words.join(' ');
}

export function cased(change: (text: string) => string): (text: string) => Scalar {
  return (text) => {
    const changed = change(text);
    return UNEVEN_LETTERS.test(text) || changed.length !== text.length ? unknowable() : changed;
  };
}

function joined(values: readonly Scalar[]): Scalar {
  let whole = '';
  for (const value of values) {
    const text = toText(value);
    if (isError(text)) {
      return text;
    }
    whole = textOf(whole + text);
  }
  return whole;
}

export function concatenate(args: Args, run: Run, evaluate: Evaluate): Scalar {
  return joined(args.map((node) => valueOf(node, run, evaluate)));
}

/** The newer one takes ranges, row by row. */
export function concat(args: Args, run: Run, evaluate: Evaluate): Scalar {
  return joined(
    args.flatMap((node) => {
      const operand = evaluate(node, run);
      return operand instanceof Reference
        ? Array.from(run.cellsIn(operand), (cell) => {
            run.hold(1);
            return cell;
          })
            .sort((a, b) => a.row - b.row || a.column - b.column)
            .map(({ value }) => value)
        : [single(operand, run)];
    }),
  );
}

/** The place of an exact match in one row or column, from 1; 0 when there is none. */
function placeIn(wanted: Scalar, list: Reference, run: Run): number {
  const isLine = list.columns === 1 || list.rows === 1;
  const isKnown = typeof wanted === 'number' || (typeof wanted === 'string' && wanted !== '');
  if (!isLine || !isKnown) {
    return unknowable();
  }
  const isWanted = (value: Scalar): boolean => {
    if (typeof wanted === 'number' && typeof value === 'number') {
      return run.arithmetic === Arithmetic.PLAIN
        ? value === wanted
        : compareNumbers(value, wanted, run.arithmetic) === 0;
    }
    return (
      typeof wanted === 'string' &&
      typeof value === 'string' &&
      fitsPattern(value, wanted, run.tick)
    );
  };
  for (const { column, row, value } of run.cellsIn(list)) {
    if (isWanted(value)) {
      return row - list.area.top + column - list.area.left + 1;
    }
  }
  return 0;
}

/** 0 or FALSE, also when it is left empty after the comma. Anything else looks for the nearest value. */
function assertExact(node: FormulaNode | undefined, run: Run, evaluate: Evaluate): void {
  const value = valueOf(node, run, evaluate);
  if (value !== 0 && value !== false && value !== null) {
    unknowable();
  }
}

function cellAt(table: Reference, column: number, row: number): Reference {
  const [x, y] = [table.area.left + column - 1, table.area.top + row - 1];
  return new Reference(table.sheet, { left: x, right: x, top: y, bottom: y });
}

/** VLOOKUP for an exact match. */
export function lookUp(
  [node, table, position, isNear]: Args,
  run: Run,
  evaluate: Evaluate,
): Scalar {
  const wanted = valueOf(node, run, evaluate);
  if (isError(wanted)) {
    return wanted;
  }
  assertExact(isNear, run, evaluate);
  const range = table === undefined ? null : evaluate(table, run);
  const column = wholeOf(position, run, evaluate);
  if (!(range instanceof Reference) || isError(column)) {
    return unknowable();
  }
  const row = placeIn(
    wanted,
    new Reference(range.sheet, { ...range.area, right: range.area.left }),
    run,
  );
  if (column < 1 || column > range.columns) {
    // With both mistakes at once, which one is told is not certain.
    return row === 0 ? unknowable() : failure(column < 1 ? CellError.VALUE : CellError.REFERENCE);
  }
  return row === 0 ? failure(CellError.NOT_AVAILABLE) : single(cellAt(range, column, row), run);
}

/** MATCH for an exact match. */
export function match([node, list, kind]: Args, run: Run, evaluate: Evaluate): Scalar {
  const wanted = valueOf(node, run, evaluate);
  if (isError(wanted)) {
    return wanted;
  }
  assertExact(kind, run, evaluate);
  const range = list === undefined ? null : evaluate(list, run);
  const place = range instanceof Reference ? placeIn(wanted, range, run) : unknowable();
  return place === 0 ? failure(CellError.NOT_AVAILABLE) : place;
}

/** INDEX for one cell of a range. 0 would be a whole row or column. */
export function pick([node, first, second]: Args, run: Run, evaluate: Evaluate): Operand {
  const range = node === undefined ? null : evaluate(node, run);
  if (!(range instanceof Reference)) {
    return unknowable();
  }
  const a = wholeOf(first, run, evaluate);
  const b = second === undefined ? 1 : wholeOf(second, run, evaluate);
  if (isError(a) || isError(b)) {
    return isError(a) ? a : b;
  }
  if (a < 1 || b < 1 || (second === undefined && range.rows > 1 && range.columns > 1)) {
    return unknowable();
  }
  // With one number, a single row counts across.
  const [row, column] = second === undefined && range.rows === 1 ? [1, a] : [a, b];
  return row > range.rows || column > range.columns
    ? failure(CellError.REFERENCE)
    : cellAt(range, column, row);
}
