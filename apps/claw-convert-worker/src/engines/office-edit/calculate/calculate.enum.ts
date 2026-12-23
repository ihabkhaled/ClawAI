/** The errors a cell can show; as written in the file. */
export enum CellError {
  NULL = '#NULL!',
  DIVISION = '#DIV/0!',
  VALUE = '#VALUE!',
  REFERENCE = '#REF!',
  NAME = '#NAME?',
  NUMBER = '#NUM!',
  NOT_AVAILABLE = '#N/A',
}

/** The parts a formula is made of. */
export enum NodeKind {
  VALUE = 'value',
  /** An argument left empty: `IF(A1,,1)`. */
  MISSING = 'missing',
  AREA = 'area',
  NAME = 'name',
  CALL = 'call',
  /** `-x`, `--x` */
  SIGN = 'sign',
  PERCENT = 'percent',
  /** `a+b-c`, from left to right */
  CHAIN = 'chain',
  /** `(x)` */
  GROUP = 'group',
}

/**
 * A sum of decimals ends in noise, and programs hide it in different ways. Everything is worked out both
 * ways; a result counts only when they agree.
 */
export enum Arithmetic {
  /** Plain floating point; comparisons look at 15 digits. */
  PLAIN = 'plain',
  /** A sum carries its rounding error along, and a difference that is only noise is zero. */
  CLEANED = 'cleaned',
}

export enum RoundingMode {
  NEAREST = 'nearest',
  AWAY = 'away',
  TOWARDS_ZERO = 'towards_zero',
}
