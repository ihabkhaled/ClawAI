/* oxlint-disable security/detect-object-injection -- the index is a counter of this file, never a name from a workbook */
import { XLSX_MAX_ROWS } from '../constants/office-edit.constants';
import { CellError, NodeKind } from './calculate.enum';
import type { Evaluate, FormulaFunction, FormulaNode, Run, Scalar } from './calculate.types';
import { criterionOf, matching } from './criteria.utility';
import { applied, scaled, single } from './operate.utility';
import { type FormulaError, Grid, Reference } from './operands';
import { failure, finite, isError, toNumber, total, unknowable } from './values.utility';

/** The one error of a block. Which of two kinds is met first depends on the program. */
function errorAmong(values: readonly Scalar[], isInLine: boolean): FormulaError | null {
  const errors = values.filter((value) => isError(value));
  const [first] = errors;
  if (first === undefined) {
    return null;
  }
  return isInLine || errors.every(({ code }) => code === first.code) ? first : unknowable();
}

function isLine(reference: Reference): boolean {
  return reference.columns === 1 || reference.rows === 1;
}

function valuesIn(reference: Reference, run: Run): Scalar[] {
  return Array.from(run.cellsIn(reference), ({ value }) => {
    run.hold(1);
    return value;
  });
}

/** A value written into the formula itself. What a function hands over may count as a cell or not. */
function direct(node: FormulaNode, value: Scalar): Scalar {
  const isPlain = typeof value === 'number' || isError(value);
  return isPlain || (node.kind !== NodeKind.CALL && value !== null) ? value : unknowable();
}

/** What a total adds up: in a range the numbers only, but `TRUE` and `"3"` as arguments count too. */
function numbersOf(
  args: readonly FormulaNode[],
  run: Run,
  evaluate: Evaluate,
): number[] | FormulaError {
  const lists: number[][] = [];
  for (const node of args) {
    const operand = evaluate(node, run);
    if (operand instanceof Reference) {
      const values = valuesIn(operand, run);
      const error = errorAmong(values, isLine(operand));
      if (error !== null) {
        return error;
      }
      lists.push(values.filter((value) => typeof value === 'number'));
    } else {
      const number = toNumber(direct(node, single(operand, run)));
      if (isError(number)) {
        return number;
      }
      lists.push([number]);
    }
  }
  return lists.flat();
}

function overNumbers(work: (numbers: number[], run: Run) => Scalar): FormulaFunction {
  return (args, run, evaluate) => {
    const numbers = numbersOf(args, run, evaluate);
    return isError(numbers) ? numbers : work(numbers, run);
  };
}

function added(numbers: readonly number[], run: Run): Scalar {
  return finite(total(numbers, run.arithmetic));
}

function averaged(numbers: readonly number[], run: Run): Scalar {
  return numbers.length === 0
    ? failure(CellError.DIVISION)
    : finite(total(numbers, run.arithmetic) / numbers.length);
}

export function sum(): FormulaFunction {
  return overNumbers(added);
}

export function average(): FormulaFunction {
  return overNumbers(averaged);
}

/** MIN and MAX; 0 when there is no number at all. */
export function extreme(pick: (a: number, b: number) => number): FormulaFunction {
  return overNumbers((numbers) =>
    numbers.length === 0 ? 0 : numbers.reduce((best, value) => pick(best, value)),
  );
}

function counting(isCounted: (value: Scalar, isInCell: boolean) => boolean): FormulaFunction {
  return (args, run, evaluate) => {
    let count = 0;
    for (const node of args) {
      const operand = evaluate(node, run);
      count +=
        operand instanceof Reference
          ? valuesIn(operand, run).filter((value) => isCounted(value, true)).length
          : Number(isCounted(direct(node, single(operand, run)), false));
    }
    return count;
  };
}

export function countNumbers(): FormulaFunction {
  return counting((value, isInCell) =>
    isInCell || isError(value) ? typeof value === 'number' : !isError(toNumber(value)),
  );
}

export function countFilled(): FormulaFunction {
  return counting((value) => value !== null);
}

/** AND and OR look at every argument, and pass over the text and the blanks of a range. */
export function overConditions(work: (values: readonly boolean[]) => boolean): FormulaFunction {
  return (args, run, evaluate) => {
    const found: boolean[] = [];
    for (const node of args) {
      const operand = evaluate(node, run);
      const isRange = operand instanceof Reference;
      const values = isRange ? valuesIn(operand, run) : [single(operand, run)];
      const error = errorAmong(values, !isRange || isLine(operand));
      if (error !== null) {
        return error;
      }
      const plain = values.filter((value) => ['boolean', 'number'].includes(typeof value));
      if (!isRange && plain.length === 0) {
        return unknowable();
      }
      for (const value of plain) {
        found.push(Boolean(value));
      }
    }
    return found.length === 0 ? failure(CellError.VALUE) : work(found);
  };
}

function rangeOf(node: FormulaNode | undefined, run: Run, evaluate: Evaluate): Reference {
  const operand = node === undefined ? null : evaluate(node, run);
  return operand instanceof Reference ? operand : unknowable();
}

/** Ranges and conditions in turn, with a range to take the numbers from if there is one. */
function met(
  pairs: readonly FormulaNode[],
  sums: readonly FormulaNode[],
  run: Run,
  evaluate: Evaluate,
): ReturnType<typeof matching> {
  if (pairs.length % 2 !== 0) {
    return unknowable();
  }
  const ranges = pairs.filter((_, index) => index % 2 === 0);
  const conditions = pairs.filter((_, index) => index % 2 === 1);
  return matching(
    [...ranges, ...sums].map((node) => rangeOf(node, run, evaluate)),
    conditions.map((node) => criterionOf(single(evaluate(node, run), run), run)),
    run,
  );
}

function overChosen(
  work: (numbers: readonly number[], run: Run) => Scalar,
  sides: (args: readonly FormulaNode[]) => [FormulaNode[], FormulaNode[]],
): FormulaFunction {
  return (args, run, evaluate) => {
    const [pairs, sums] = sides(args);
    const values = met(pairs, sums, run, evaluate).rows.map((row) => row.at(-1) ?? null);
    const error = errorAmong(values, false);
    return (
      error ??
      work(
        values.filter((value) => typeof value === 'number'),
        run,
      )
    );
  };
}

/** SUMIF(range, condition, numbers); without the last, the range itself is added up. */
function numbersLast(args: readonly FormulaNode[]): [FormulaNode[], FormulaNode[]] {
  return [args.slice(0, 2), args.slice(2, 3).length === 0 ? args.slice(0, 1) : args.slice(2, 3)];
}

/** SUMIFS(numbers, range, condition, ...) */
function numbersFirst(args: readonly FormulaNode[]): [FormulaNode[], FormulaNode[]] {
  return [args.slice(1), args.slice(0, 1)];
}

export function sumIf(isPlural: boolean): FormulaFunction {
  return overChosen(added, isPlural ? numbersFirst : numbersLast);
}

export function averageIf(isPlural: boolean): FormulaFunction {
  return overChosen(averaged, isPlural ? numbersFirst : numbersLast);
}

export function countIfs(args: readonly FormulaNode[], run: Run, evaluate: Evaluate): Scalar {
  const { rows, blanks } = met(args, [], run, evaluate);
  return rows.length + blanks;
}

/** A range as a full block of values, blanks included. At most as many as one column holds. */
function blockOf(reference: Reference, run: Run): Grid {
  const { columns, rows, area } = reference;
  if (columns * rows > XLSX_MAX_ROWS) {
    return unknowable();
  }
  run.tick(columns * rows);
  run.hold(columns * rows);
  const values = Array.from({ length: columns * rows }, (): Scalar => null);
  for (const { column, row, value } of run.cellsIn(reference)) {
    values[(row - area.top) * columns + column - area.left] = value;
  }
  return new Grid(columns, rows, values);
}

function combined(
  left: Scalar | Grid,
  right: Scalar | Grid,
  work: (a: Scalar, b: Scalar) => Scalar,
  run: Run,
): Scalar | Grid {
  const sides = [left, right];
  const shape = sides.find((side) => side instanceof Grid);
  if (shape === undefined) {
    return work(left as Scalar, right as Scalar);
  }
  const { columns, rows, values } = shape;
  const isSameShape = sides.every(
    (side) => !(side instanceof Grid) || (side.columns === columns && side.rows === rows),
  );
  if (!isSameShape) {
    return unknowable();
  }
  run.tick(values.length);
  run.hold(values.length);
  const at = (side: Scalar | Grid, index: number): Scalar =>
    side instanceof Grid ? (side.values[index] ?? null) : side;
  const made = values.map((_, index) => work(at(left, index), at(right, index)));
  return new Grid(columns, rows, made);
}

/** Inside SUMPRODUCT a range stands for all of its values: `(A1:A9="tea")*B1:B9`. */
function gridOf(node: FormulaNode, run: Run, evaluate: Evaluate): Scalar | Grid {
  const inside = (inner: FormulaNode): Scalar | Grid => gridOf(inner, run, evaluate);
  const each = (inner: FormulaNode, change: (number: number) => number): Scalar | Grid =>
    combined(inside(inner), null, (value) => scaled(value, change), run);
  switch (node.kind) {
    case NodeKind.AREA: {
      const reference = run.areaOf(node);
      const isOne = reference.columns === 1 && reference.rows === 1;
      return isOne ? single(reference, run) : blockOf(reference, run);
    }
    case NodeKind.NAME: {
      return inside(run.named(node.name));
    }
    case NodeKind.GROUP: {
      return inside(node.node);
    }
    case NodeKind.SIGN: {
      const sign = node.minuses % 2 === 0 ? 1 : -1;
      return each(node.node, (number) => number * sign);
    }
    case NodeKind.PERCENT: {
      return each(node.node, (number) => number / 100);
    }
    case NodeKind.CHAIN: {
      return node.rest.reduce(
        (value, { operator, node: next }) =>
          combined(value, inside(next), (a, b) => applied(operator, a, b, run, false), run),
        inside(node.first),
      );
    }
    default: {
      return single(evaluate(node, run), run);
    }
  }
}

/** Without any range: a plain product. */
function productOf(values: readonly (Scalar | Grid)[]): Scalar {
  const plain = values.filter((value) => typeof value === 'number' || isError(value));
  const product = plain.map(Number).reduce((all, value) => all * value, 1);
  return plain.length === values.length
    ? (errorAmong(plain, true) ?? finite(product))
    : unknowable();
}

/** Multiplies side by side and adds up. Whatever is not a number counts as 0, TRUE too. */
export function sumProduct(args: readonly FormulaNode[], run: Run, evaluate: Evaluate): Scalar {
  const sides = args.map((node) => gridOf(node, run, evaluate));
  const grids = sides.filter((side) => side instanceof Grid);
  const [first] = grids;
  if (first === undefined) {
    return productOf(sides);
  }
  if (grids.length !== sides.length) {
    return unknowable();
  }
  if (grids.some(({ columns, rows }) => columns !== first.columns || rows !== first.rows)) {
    return failure(CellError.VALUE);
  }
  run.tick(first.values.length * grids.length);
  const products = first.values.map((_, index): Scalar => {
    let product: Scalar = 1;
    for (const { values } of grids) {
      const value = values[index] ?? null;
      const factor = typeof value === 'number' || isError(value) ? value : 0;
      product = applied('*', product, factor, run, false);
    }
    return product;
  });
  return errorAmong(products, false) ?? added(products.map(Number), run);
}
