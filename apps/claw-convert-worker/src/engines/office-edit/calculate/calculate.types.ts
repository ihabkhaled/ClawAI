import type { SheetArea } from '../types/office-edit.types';
import type { Arithmetic, NodeKind } from './calculate.enum';
import type { FormulaError, Grid, Reference } from './operands';

/** What one cell holds; null is a blank one. */
export type Scalar = number | string | boolean | null | FormulaError;

export type Operand = Scalar | Reference | Grid;

/** One end of a reference; what has a `$` stays where it is when the formula is filled down. */
export type Corner = {
  column: number;
  row: number;
  isColumnFixed: boolean;
  isRowFixed: boolean;
};

export type AreaNode = {
  kind: NodeKind.AREA;
  /** Lower case; null is the sheet the formula stands on. */
  sheet: string | null;
  from: Corner;
  to: Corner;
};

export type FormulaNode =
  | AreaNode
  | { kind: NodeKind.VALUE; value: Scalar }
  | { kind: NodeKind.MISSING }
  | { kind: NodeKind.NAME; name: string }
  | { kind: NodeKind.CALL; name: string; args: FormulaNode[] }
  | { kind: NodeKind.SIGN; minuses: number; node: FormulaNode }
  | { kind: NodeKind.PERCENT; node: FormulaNode }
  | { kind: NodeKind.GROUP; node: FormulaNode }
  | { kind: NodeKind.CHAIN; first: FormulaNode; rest: { operator: string; node: FormulaNode }[] };

export type ParsedFormula = {
  root: FormulaNode;
  areas: AreaNode[];
  names: string[];
  /** It calls the clock, chance, or something outside the workbook. */
  isVolatile: boolean;
  /** A SUMIF whose last range has another size: it reads more cells than it names. */
  isUneven: boolean;
};

export type FormulaToken = { type: TokenType; text: string; area?: AreaNode };

export type TokenType = 'text' | 'error' | 'area' | 'number' | 'call' | 'name' | 'operator';

/** A formula as the sheet stores it. */
export type FormulaCell = {
  sheet: string;
  column: number;
  row: number;
  text: string;
  /** Empty for an ordinary one, else `shared`, `array` or `dataTable`. */
  type: string;
  sharedIndex: string;
  /** The cells it fills or lends its text to. */
  fills: SheetArea | null;
  /** The result saved with it; undefined when there is none, or none we can be sure of. */
  stored: Scalar | undefined;
};

/** Where a cell of the edited workbook stood in the one before the edit. */
export type PlaceBefore = (
  cell: Pick<FormulaCell, 'sheet' | 'column' | 'row'>,
) => Pick<FormulaCell, 'column' | 'row'>;

export type Entry = Scalar | FormulaCell;

/** The filled cells of one column, from the top down. */
export type ColumnCells = { rows: number[]; entries: Entry[] };

export type SheetCells = {
  columns: Map<number, ColumnCells>;
  /** The first cell of every formula that was filled down; null when two claim the same index. */
  shared: Map<string, FormulaCell | null>;
  /** Formulas that fill more cells than their own. */
  spills: FormulaCell[];
};

export type XmlTag = {
  name: string;
  isEnd: boolean;
  isEmpty: boolean;
  attributes: string;
  text: string;
};

/** What was read of one cell so far. */
export type DraftCell = {
  column: number;
  row: number;
  type: string;
  /** Its value is a picture, a share price or the like, kept somewhere else. */
  isRich: boolean;
  formula: Pick<FormulaCell, 'text' | 'type' | 'sharedIndex' | 'fills'> | null;
  value: { text: string; attributes: string } | null;
  inline: string | undefined;
};

export type Budget = {
  /** Counts work; throws when the time is over. */
  tick: (steps: number) => void;
  /** Whether that many more bytes of the file may be read, or of results written into it. */
  canRead: (bytes: number) => boolean;
};

export type Workbook = {
  budget: Budget;
  /** Whether its settings are the usual ones, so that its results can be worked out here. */
  isUsual: boolean;
  /** Whether the program that saved it vouches for the saved results. */
  isTrusted: boolean;
  /** null for a sheet that is not there or not understood. */
  sheet: (name: string) => SheetCells | null;
  /** The cells a name stands for, or its value; null when that depends on where it is used. */
  named: (name: string) => ParsedFormula | null;
  parsed: (text: string) => ParsedFormula | null;
};

export type FoundCell = { column: number; row: number; value: Scalar };

/** Everything a formula needs while it is worked out. */
export type Run = {
  arithmetic: Arithmetic;
  tick: (steps: number) => void;
  /** The area of a reference, moved as far as the formula was filled down. */
  areaOf: (node: AreaNode) => Reference;
  named: (name: string) => FormulaNode;
  /** The filled cells of an area, column by column from the top down. */
  cellsIn: (reference: Reference) => Iterable<FoundCell>;
  /** Counts values this formula keeps in memory; too many, and it has no result. */
  hold: (values: number) => void;
};

export type Args = readonly FormulaNode[];

export type Evaluate = (node: FormulaNode, run: Run) => Operand;

export type FormulaFunction = (args: Args, run: Run, evaluate: Evaluate) => Operand;

/** Whether a cell meets the condition of a SUMIF or COUNTIF. */
export type Criterion = (cell: Scalar) => boolean;

/** What is known about one formula. */
export type Outcome = {
  /** undefined: no result we can stand for. */
  value: Scalar | undefined;
  /** Nothing it reads changes by itself. */
  isSteady: boolean;
  /** The file's own saved result is another one. */
  isContradicted: boolean;
};

/** What a formula says, the areas it and its names read, and how far all of it is moved. */
export type FormulaPlan = {
  formula: ParsedFormula;
  areas: readonly (readonly AreaNode[])[];
  columns: number;
  rows: number;
};

/** A formula whose sources are being worked out first. */
export type OpenFormula = {
  cell: FormulaCell;
  plan: FormulaPlan | null;
  sources: Iterator<FormulaCell>;
  waitsFor: FormulaCell | null;
  isSteady: boolean;
};

export type CalculatorOptions = {
  arithmetic: Arithmetic;
  maxFormulas: number;
  /** Whether the edit may have changed the result. */
  isStale: (cell: FormulaCell) => boolean;
  /** Whether our way of working did not give the saved result before the edit. */
  isRefuted: (cell: FormulaCell) => boolean;
};

export type CalculationLimits = {
  maxCalculatedFormulas: number;
  maxCalculationMs: number;
  maxCalculationBytes: number;
};
