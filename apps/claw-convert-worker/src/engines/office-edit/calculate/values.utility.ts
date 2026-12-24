import {
  DIGITS,
  LAST_BITS,
  MAX_PATTERN,
  MAX_TEXT,
  NOISE,
  SKIPPED_MARKS,
  SMALLEST,
  WRITTEN_OUT,
} from './calculate.constants';
import { Arithmetic, CellError, RoundingMode } from './calculate.enum';
import type { Run, Scalar } from './calculate.types';
import { FormulaError, Unknowable } from './operands';

export function unknowable(): never {
  throw new Unknowable();
}

export function isError(value: unknown): value is FormulaError {
  return value instanceof FormulaError;
}

export function failure(code: CellError): FormulaError {
  return new FormulaError(code);
}

/** The same result, numbers up to a share of their size. */
export function agrees(a: Scalar, b: Scalar, share: number): boolean {
  if (isError(a) && isError(b)) {
    return a.code === b.code;
  }
  return typeof a === 'number' && typeof b === 'number'
    ? Math.abs(a - b) <= share * Math.max(Math.abs(a), Math.abs(b))
    : a === b;
}

export function hasDigit(text: string): boolean {
  return /\p{N}/u.test(text);
}

/** Letters that are stored as two (emoji, rare signs) count as one or as two. */
export function isPaired(text: string): boolean {
  return /[\uD800-\uDFFF]/.test(text);
}

/** A result as a cell can hold it. */
export function finite(result: number): number | FormulaError {
  if (!Number.isFinite(result)) {
    return failure(CellError.NUMBER);
  }
  if (result !== 0 && Math.abs(result) < SMALLEST) {
    unknowable();
  }
  // Minus zero is no value of a spreadsheet.
  return result === 0 ? 0 : result;
}

/** `1.5` or `1/2` typed as text is another number in another country, so only plain digits count. */
export function toNumber(value: Scalar): number | FormulaError {
  if (typeof value !== 'string') {
    return isError(value) ? value : Number(value);
  }
  if (/^-?\d{1,15}$/u.test(value)) {
    return Number(value);
  }
  return hasDigit(value) ? unknowable() : failure(CellError.VALUE);
}

/** Decimals and TRUE are written in the language of the reader's program, so only whole numbers count. */
export function toText(value: Scalar): string | FormulaError {
  if (typeof value === 'string' || isError(value)) {
    return value;
  }
  if (value === null) {
    return '';
  }
  const shown = Number(Number(value).toPrecision(DIGITS));
  const isPlain = typeof value === 'number' && Number.isInteger(shown);
  return isPlain && Math.abs(shown) < WRITTEN_OUT ? String(shown) : unknowable();
}

export function toCondition(value: Scalar): boolean | FormulaError {
  if (typeof value === 'string') {
    // "TRUE" would do, and so would the word for it in the reader's language.
    return unknowable();
  }
  return isError(value) ? value : Boolean(value);
}

export function textOf(text: string): string {
  return text.length > MAX_TEXT ? unknowable() : text;
}

/** Below zero, zero or above, as for a sort. */
export function compareNumbers(a: number, b: number, arithmetic: Arithmetic): number {
  if (arithmetic === Arithmetic.PLAIN) {
    return Number(a.toPrecision(DIGITS)) - Number(b.toPrecision(DIGITS));
  }
  return Math.abs(a - b) <= NOISE * Math.max(Math.abs(a), Math.abs(b)) ? 0 : a - b;
}

function loosened(text: string): string {
  return (
    text
      .normalize('NFKC')
      .replaceAll(SKIPPED_MARKS, '')
      // The two Japanese alphabets.
      .replaceAll(/[\u30A1-\u30F6]/gu, (kana) => String.fromCharCode(kana.charCodeAt(0) - 0x60))
      .toLowerCase()
  );
}

/** Capitals do not count. Texts that differ only in how they are encoded are left undecided. */
export function sameText(a: string, b: string, tick: (steps: number) => void): boolean {
  tick(a.length + b.length);
  if (a === b || a.toLowerCase() === b.toLowerCase()) {
    return true;
  }
  return loosened(a) === loosened(b) ? unknowable() : false;
}

function rankOf(value: Scalar): number {
  const kinds = ['number', 'string', 'boolean'];
  return kinds.indexOf(typeof value);
}

function blankLike(other: Scalar): Scalar {
  if (typeof other === 'string') {
    return '';
  }
  return typeof other === 'boolean' ? false : 0;
}

/** The order of two values that are not errors: numbers, then texts, then FALSE and TRUE. */
export function compareValues(left: Scalar, right: Scalar, run: Run): number {
  const a = left ?? blankLike(right);
  const b = right ?? blankLike(left);
  if (rankOf(a) !== rankOf(b)) {
    return rankOf(a) - rankOf(b);
  }
  if (typeof a === 'string' && typeof b === 'string') {
    // NaN: not the same. Which comes first depends on the language.
    return sameText(a, b, run.tick) ? 0 : Number.NaN;
  }
  return compareNumbers(Number(a), Number(b), run.arithmetic);
}

/** `isLast`: the last step of a whole formula, where Excel too takes noise for zero. */
export function add(a: number, b: number, arithmetic: Arithmetic, isLast: boolean): number {
  const sum = a + b;
  const size = Math.max(Math.abs(a), Math.abs(b));
  const noise = arithmetic === Arithmetic.CLEANED ? NOISE : LAST_BITS;
  const isCleaned = isLast || arithmetic === Arithmetic.CLEANED;
  return isCleaned && Math.abs(sum) <= noise * size ? 0 : sum;
}

export function total(numbers: Iterable<number>, arithmetic: Arithmetic): number {
  let sum = 0;
  let lost = 0;
  for (const value of numbers) {
    const next = sum + value;
    // What did not fit into the sum any more (Neumaier).
    lost += Math.abs(sum) >= Math.abs(value) ? sum - next + value : value - next + sum;
    sum = next;
  }
  return arithmetic === Arithmetic.CLEANED && Number.isFinite(sum) ? sum + lost : sum;
}

/** `1.005` moved two places is exactly 100.5, which floating point alone misses. */
function moved(digits: string, places: number): number {
  const [mantissa = '', exponent = '0'] = digits.split('e');
  return Number(`${mantissa}e${String(Number(exponent) + places)}`);
}

/**
 * Rounds the number as it is written with 15 digits. A result such as 80.49999999999999 for 80.5 is a half,
 * or not, depending on the program; the same goes for a cut at a whole number.
 */
export function roundTo(value: number, places: number, mode: RoundingMode): number | FormulaError {
  const size = Math.abs(value);
  if (size === 0) {
    return 0;
  }
  if (size >= WRITTEN_OUT || Math.abs(places) > DIGITS * 2) {
    return unknowable();
  }
  const written = Number(size.toPrecision(DIGITS));
  const scaled = moved(size.toExponential(DIGITS - 1), places);
  const isAway = mode === RoundingMode.AWAY;
  const isEdge =
    mode === RoundingMode.NEAREST ? Math.abs(scaled % 1) === 0.5 : Number.isInteger(scaled);
  if (isEdge && (isAway ? size > written : size < written)) {
    return unknowable();
  }
  const cut = isAway ? Math.ceil(scaled) : Math.floor(scaled);
  const steps = mode === RoundingMode.NEAREST ? Math.round(scaled) : cut;
  return finite(Math.sign(value) * moved(steps.toExponential(), -places));
}

/** Whether a text fits a pattern with `*`, `?` and `~`; capitals do not count. */
export function fitsPattern(text: string, pattern: string, tick: (steps: number) => void): boolean {
  if (pattern.length > MAX_PATTERN) {
    unknowable();
  }
  if (!/[*?~]/u.test(pattern)) {
    return sameText(text, pattern, tick);
  }
  // A lone `~`, and what `?` means for a letter that is stored as two, differ between programs.
  if (pattern.replaceAll(/~[*?~]/gu, '').includes('~') || isPaired(text)) {
    unknowable();
  }
  if (fits(text.toLowerCase(), pattern.toLowerCase(), tick)) {
    // Whether an empty result of a formula counts as a text is not the same everywhere.
    return text === '' ? unknowable() : true;
  }
  tick(text.length);
  return fits(loosened(text), loosened(pattern), tick) ? unknowable() : false;
}

function fits(text: string, pattern: string, tick: (steps: number) => void): boolean {
  const parts = [...pattern.matchAll(/~[*?~]|[^]/gu)].map(([part]) => part);
  const letters = [...text];
  let at = 0;
  let part = 0;
  // Where the last `*` stands, and how much it has swallowed so far.
  let star = -1;
  let swallowed = 0;
  while (at < letters.length) {
    tick(1);
    const wanted = parts.at(part) ?? '';
    const isInside = part < parts.length;
    if (isInside && wanted === '*') {
      star = part;
      swallowed = at;
      part += 1;
    } else if (isInside && (wanted === '?' || wanted.at(-1) === letters.at(at))) {
      at += 1;
      part += 1;
    } else if (star >= 0) {
      swallowed += 1;
      at = swallowed;
      part = star + 1;
    } else {
      return false;
    }
  }
  return parts.slice(part).every((rest) => rest === '*');
}
