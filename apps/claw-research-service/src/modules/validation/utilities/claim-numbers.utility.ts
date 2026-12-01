import { CLAIM_YEAR_MAX, CLAIM_YEAR_MIN } from '../constants/claim.constants';
import {
  ARABIC_PERCENT_PHRASES,
  CLAIM_NUMBER_MAX_CHARS,
  CLAIM_NUMBER_PATTERN,
  CURRENCY_BEFORE_PATTERN,
  CURRENCY_LOOKBEHIND_CHARS,
  NUMBER_SCALE_WORDS,
  UNIT_AFTER_PATTERN,
  UNIT_ALIASES,
  UNIT_LOOKAHEAD_CHARS,
} from '../constants/number.constants';
import { TEXT_NOISE_PATTERN } from '../constants/text.constants';
import { NumberKind } from '../enums/number-kind.enum';
import { foldDigits } from './research-text.utility';
import type { ClaimNumber } from '../types/validation.types';

/**
 * The comparable figures of one sentence: quantities with a KNOWN unit or
 * currency, and bare years. A number with no known unit says nothing two sources
 * could be compared on, so it is left out.
 */
export function numbersOf(sentence: string): ClaimNumber[] {
  const text = foldDigits(
    sentence.normalize('NFKC').replaceAll(TEXT_NOISE_PATTERN, ''),
  ).toLowerCase();
  const found: ClaimNumber[] = [];
  for (const match of text.matchAll(CLAIM_NUMBER_PATTERN)) {
    const raw = trimSeparators(match[0]);
    if (raw.length > CLAIM_NUMBER_MAX_CHARS) {
      continue;
    }
    const before = text.slice(Math.max(0, match.index - CURRENCY_LOOKBEHIND_CHARS), match.index);
    const after = text.slice(
      match.index + raw.length,
      match.index + raw.length + UNIT_LOOKAHEAD_CHARS,
    );
    const number = readNumber(raw, before, after);
    if (number !== null) {
      found.push(number);
    }
  }
  return found;
}

/** "24.1." and "8,849, " end a sentence or a list item, not the number. */
function trimSeparators(run: string): string {
  let end = run.length;
  while (end > 0 && !/\d/u.test(run.charAt(end - 1))) {
    end -= 1;
  }
  return run.slice(0, end);
}

function readNumber(raw: string, before: string, after: string): ClaimNumber | null {
  const parsed = canonicalValue(raw);
  if (parsed === null) {
    return null;
  }
  const currency = CURRENCY_BEFORE_PATTERN.exec(before)?.[1];
  const { scale, rest } = scaleOf(after, currency !== undefined);
  const unit = currency === undefined ? unitOf(rest) : (UNIT_ALIASES.get(currency) ?? null);
  if (unit !== null) {
    return { value: parsed * scale, unit, kind: NumberKind.QUANTITY };
  }
  return isYear(raw, parsed) && scale === 1
    ? { value: parsed, unit: null, kind: NumberKind.YEAR }
    : null;
}

function isYear(raw: string, value: number): boolean {
  return /^\d{4}$/u.test(raw) && value >= CLAIM_YEAR_MIN && value <= CLAIM_YEAR_MAX;
}

/** "million" and friends after the number; "$2.5m" reads as millions. */
function scaleOf(after: string, hasCurrency: boolean): { scale: number; rest: string } {
  const match = UNIT_AFTER_PATTERN.exec(after);
  const word = match?.[1];
  if (match === null || word === undefined) {
    return { scale: 1, rest: after };
  }
  const scale = hasCurrency && word === 'm' ? 1e6 : NUMBER_SCALE_WORDS.get(word);
  return scale === undefined
    ? { scale: 1, rest: after }
    : { scale, rest: after.slice(match[0].length) };
}

function unitOf(after: string): string | null {
  const trimmed = after.trimStart();
  if (ARABIC_PERCENT_PHRASES.some((phrase) => trimmed.startsWith(phrase))) {
    return '%';
  }
  const word = UNIT_AFTER_PATTERN.exec(after)?.[1];
  return word === undefined ? null : (UNIT_ALIASES.get(word) ?? null);
}

/**
 * `8,849`, `8.849`, `8 849` (no-break space) are 8849; `24.1`, `24,1` and `24٫1`
 * are 24.1. With both separators the last one is the decimal point; a single one
 * followed by exactly three digits groups thousands.
 */
function canonicalValue(raw: string): number | null {
  const spaced = raw.replaceAll(/[\u00A0\u202F\u066C]/gu, '').replaceAll('\u066B', '.');
  const lastDot = spaced.lastIndexOf('.');
  const lastComma = spaced.lastIndexOf(',');
  const separators = spaced.match(/[.,]/gu)?.length ?? 0;
  const last = Math.max(lastDot, lastComma);
  const mixed = lastDot !== -1 && lastComma !== -1;
  const groupsThousands =
    separators === 1 && spaced.length - last - 1 === 3 && !spaced.startsWith('0');
  const decimalAt = mixed || (separators === 1 && !groupsThousands) ? last : -1;
  const whole = (decimalAt === -1 ? spaced : spaced.slice(0, decimalAt)).replaceAll(/[.,]/gu, '');
  const fraction = decimalAt === -1 ? '' : `.${spaced.slice(decimalAt + 1)}`;
  const value = Number(`${whole}${fraction}`);
  return Number.isFinite(value) ? value : null;
}
