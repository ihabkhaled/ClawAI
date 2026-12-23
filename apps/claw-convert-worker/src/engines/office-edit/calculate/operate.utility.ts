import { CellError } from './calculate.enum';
import type { Operand, Run, Scalar } from './calculate.types';
import { Grid, Reference } from './operands';
import {
  add,
  compareValues,
  failure,
  finite,
  isError,
  textOf,
  toNumber,
  toText,
  unknowable,
} from './values.utility';

/** The one value of an operand. A range where one value belongs depends on the version of Excel. */
export function single(operand: Operand, run: Run): Scalar {
  if (operand instanceof Grid) {
    return unknowable();
  }
  if (!(operand instanceof Reference)) {
    return operand;
  }
  if (operand.columns > 1 || operand.rows > 1) {
    return unknowable();
  }
  for (const { value } of run.cellsIn(operand)) {
    return value;
  }
  return null;
}

function power(base: number, exponent: number): Scalar {
  if (base === 0 && exponent <= 0) {
    return failure(exponent === 0 ? CellError.NUMBER : CellError.DIVISION);
  }
  return finite(base ** exponent);
}

function compared(operator: string, order: number): boolean {
  if (operator === '=' || operator === '<>') {
    return (order === 0) === (operator === '=');
  }
  if (Number.isNaN(order)) {
    return unknowable();
  }
  const isSame = order === 0;
  return (isSame && operator.endsWith('=')) || (!isSame && order < 0 === operator.startsWith('<'));
}

/** One step of a formula; the left error wins. `isLast`: nothing follows it. */
export function applied(
  operator: string,
  left: Scalar,
  right: Scalar,
  run: Run,
  isLast: boolean,
): Scalar {
  if (isError(left) || isError(right)) {
    return isError(left) ? left : right;
  }
  if (operator === '&') {
    const [a, b] = [toText(left), toText(right)];
    return isError(a) || isError(b) ? unknowable() : textOf(a + b);
  }
  if (/[<=>]/u.test(operator)) {
    return compared(operator, compareValues(left, right, run));
  }
  const [a, b] = [toNumber(left), toNumber(right)];
  if (isError(a) || isError(b)) {
    return isError(a) ? a : b;
  }
  switch (operator) {
    case '+': {
      return finite(add(a, b, run.arithmetic, isLast));
    }
    case '-': {
      return finite(add(a, -b, run.arithmetic, isLast));
    }
    case '*': {
      return finite(a * b);
    }
    case '/': {
      return b === 0 ? failure(CellError.DIVISION) : finite(a / b);
    }
    default: {
      return power(a, b);
    }
  }
}

/** `-x` and `x%`: both turn a text of digits into a number. */
export function scaled(value: Scalar, factor: (number: number) => number): Scalar {
  const number = toNumber(value);
  return isError(number) ? number : finite(factor(number));
}
