import type { SheetArea } from '../types/office-edit.types';
import type { CellError } from './calculate.enum';
import type { Scalar } from './calculate.types';

/** An error is a value in a spreadsheet: it travels through everything that reads it. */
export class FormulaError {
  constructor(readonly code: CellError) {}
}

export class Reference {
  constructor(
    readonly sheet: string,
    readonly area: SheetArea,
  ) {}

  get columns(): number {
    return this.area.right - this.area.left + 1;
  }

  get rows(): number {
    return this.area.bottom - this.area.top + 1;
  }
}

/** A block of values that was worked out, row by row. */
export class Grid {
  constructor(
    readonly columns: number,
    readonly rows: number,
    readonly values: readonly Scalar[],
  ) {}
}

/** Thrown when the result cannot be told for certain. The cell then keeps none. */
export class Unknowable extends Error {}

/** Thrown when the limits of an admin are used up. */
export class OutOfBudget extends Error {}
