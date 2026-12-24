import type { CellError } from './calculate.enum';

// invariant(wire): the deepest nesting of functions Excel accepts
export const MAX_NESTING = 64;
// invariant(wire): the longest text a cell can hold
export const MAX_TEXT = 32_767;
// invariant(wire): the longest text Excel compares in a condition or a lookup
export const MAX_PATTERN = 255;
// invariant(math): Excel calculates with 15 significant digits
export const DIGITS = 15;
// invariant(math): whole numbers up to 15 digits are written out in full
export const WRITTEN_OUT = 1e15;
// invariant(math): two numbers this near each other differ by the noise of floating point only
export const NOISE = 2 ** -48;
// invariant(math): what is left of a last subtraction below this is shown as 0 by every program
export const LAST_BITS = 2 ** -50;
// invariant(math): the smallest number Excel keeps apart from 0
export const SMALLEST = 2.225_073_858_507_201_4e-308;
// invariant(math): two ways to add up may differ this much, below the 15th digit
export const AGREEMENT = 1e-14;
// invariant(math): a saved result may be this far off: some programs write fewer digits
export const SAVED_AGREEMENT = 1e-12;
// invariant(security): values one formula may take into memory, sixteen full columns or about 130 MB.
// `COUNTIFS(C:C,1,C:C,1,...)` asks for a thousand times that in 8192 characters.
export const MAX_HELD_VALUES = 16 * 1_048_576;
// invariant(security): characters of different formulas read in one job; each takes about 80 bytes once read
export const MAX_FORMULA_TEXT = 4 * 1_048_576;
// invariant(unit): how often the clock is looked at, in steps
export const STEPS_PER_LOOK = 2048;

/** Results that change by themselves, or come from outside the workbook. */
export const VOLATILE_FUNCTIONS: ReadonlySet<string> = new Set(
  (
    'NOW TODAY RAND RANDBETWEEN RANDARRAY OFFSET INDIRECT CELL INFO RTD WEBSERVICE STOCKHISTORY ' +
    'GETPIVOTDATA CUBEMEMBER CUBEVALUE CUBESET CUBESETCOUNT CUBERANKEDMEMBER CUBEMEMBERPROPERTY ' +
    'CUBEKPIMEMBER IMAGE PY COPILOT TRANSLATE DETECTLANGUAGE CALL REGISTER.ID EVALUATE'
  ).split(' '),
);

export const ERROR_CODES: ReadonlySet<string> = new Set<`${CellError}`>([
  '#NULL!',
  '#DIV/0!',
  '#VALUE!',
  '#REF!',
  '#NAME?',
  '#NUM!',
  '#N/A',
]);

/** From the loosest to the tightest. A sign binds tighter than any of them: `-2^2` is 4. */
export const OPERATOR_LEVELS: readonly ReadonlySet<string>[] = [
  new Set(['=', '<>', '<', '>', '<=', '>=']),
  new Set(['&']),
  new Set(['+', '-']),
  new Set(['*', '/']),
  new Set(['^']),
];

/**
 * One part of a formula of at most 8192 characters, tried from where the last one ended. No two branches
 * that repeat can match the same text in two ways.
 */
export const FORMULA_TOKEN =
  // oxlint-disable-next-line security/detect-unsafe-regex
  /(?<space>\s+)|"(?<text>(?:[^"]|"")*)"|(?<error>#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A))|(?:(?:'(?<quoted>(?:[^']|'')+)'|(?<plain>[\p{L}_][\p{L}\p{N}_.]*))!)?(?<area>\$?[A-Z]{1,3}\$?\d{1,7}(?::\$?[A-Z]{1,3}\$?\d{1,7})?|\$?[A-Z]{1,3}:\$?[A-Z]{1,3}|\$?\d{1,7}:\$?\d{1,7})(?![\p{L}\p{N}_.(!:#$\\?])|(?<number>(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?)(?![\p{L}\p{N}_.:!])|(?<call>[\p{L}_][\p{L}\p{N}_.]*)\(|(?<name>[\p{L}_\\][\p{L}\p{N}_.\\?]*)(?![\p{L}\p{N}_.\\?!:[#(])|(?<operator><>|<=|>=|[%&()*+,/<=>^-])/giuy;

// Linear: one optional prefix that ends at its colon.
// oxlint-disable-next-line security/detect-unsafe-regex
export const SHEET_DATA_START = /<(?:[\w.-]+:)?sheetData[\s/>]/u;
// oxlint-disable-next-line security/detect-unsafe-regex
export const SHARED_TEXTS_START = /<(?:[\w.-]+:)?sst[\s/>]/u;

/** One tag of a sheet and the text after it. Sticky: anything that is not plain XML ends the reading. */
export const SHEET_TOKEN =
  // oxlint-disable-next-line security/detect-unsafe-regex
  /<(\/?)(?:[\w.-]+:)?([\w.-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>([^<]*)/guy;

/** Characters an Office file writes as `_x000D_`; what is meant depends on the program. */
export const ESCAPED_CHARACTER = /_x[\dA-F]{4}_/iu;

/** Marks that some comparisons skip: accents set apart, joiners, the Arabic stretch. */
export const SKIPPED_MARKS = /[\p{M}\p{Cf}\u0640]/gu;

/** Letters whose capital is not one letter, or not the same one in every country. */
export const UNEVEN_LETTERS = /[\u0130\u0131\u017F\u00DF\u0149\u01F0\u03A3\u03C2\u212A]/u;

/** Text a program might take for a day, a time or a number: `5 May`, `7 pm`, `2e3`. */
export const DATE_LIKE =
  /jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d\s*[ap]m?\b|^\s*[+-]?[\d.,]+e[+-]?\d+\s*$/iu;
