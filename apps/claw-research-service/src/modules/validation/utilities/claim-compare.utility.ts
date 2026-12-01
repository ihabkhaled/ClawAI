import {
  CLAIM_CONTRADICT_MAX_RATIO,
  CLAIM_CONTRADICT_MIN_OVERLAP,
  CLAIM_CONTRADICT_MIN_SHARED,
  CLAIM_MATCH_MIN_OVERLAP,
  CLAIM_MATCH_MIN_SHARED,
  CLAIM_MONTH_WORDS,
  CLAIM_NUMBER_TOLERANCE,
} from '../constants/claim.constants';
import { NumberKind } from '../enums/number-kind.enum';
import { EvidenceRelation } from '../enums/evidence-relation.enum';
import { sharedTokenCount } from '../../research/utilities/thread-memory.utility';
import { hasBoundWording, normaliseText, wordsOf } from './research-text.utility';
import type { ClaimNumber, ClaimSentence } from '../types/validation.types';

function sameFigure(left: number, right: number): boolean {
  return (
    Math.abs(left - right) <= Math.max(Math.abs(left), Math.abs(right)) * CLAIM_NUMBER_TOLERANCE
  );
}

function figuresByUnit(numbers: readonly ClaimNumber[]): Map<string, number[]> {
  const units = new Map<string, number[]>();
  for (const { unit, value } of numbers) {
    if (unit === null) {
      continue;
    }
    const values = units.get(unit) ?? [];
    if (!values.some((existing) => sameFigure(existing, value))) {
      units.set(unit, [...values, value]);
    }
  }
  return units;
}

function yearsOf(numbers: readonly ClaimNumber[]): number[] {
  return numbers.flatMap((number) => (number.kind === NumberKind.YEAR ? [number.value] : []));
}

function monthsOf(sentence: string): number[] {
  return wordsOf(normaliseText(sentence)).flatMap((word) => {
    const month = CLAIM_MONTH_WORDS.get(word);
    return month === undefined ? [] : [month];
  });
}

/** Both name a period and share none: the two sentences are about different times. */
function differentPeriods(left: readonly number[], right: readonly number[]): boolean {
  return left.length > 0 && right.length > 0 && !left.some((value) => right.includes(value));
}

/** The units both sentences report, with each side's distinct figures. */
function commonUnits(
  claim: ClaimSentence,
  other: ClaimSentence,
): Array<{ unit: string; ours: number[]; theirs: number[] }> {
  const theirs = figuresByUnit(other.numbers);
  return [...figuresByUnit(claim.numbers)].flatMap(([unit, ours]) => {
    const values = theirs.get(unit);
    return values === undefined ? [] : [{ unit, ours, theirs: values }];
  });
}

/**
 * How `other` (a sentence of another source) relates to `claim`: SUPPORTS when it
 * is about the same point and reports the same figure (or the same year, with no
 * unit to compare); CONTRADICTS only when each side reports exactly ONE figure of
 * a shared unit, they differ, the wording is close and no month or year says they
 * are about different times. Anything else is neither (null).
 */
export function relationOf(claim: ClaimSentence, other: ClaimSentence): EvidenceRelation | null {
  const shared = sharedTokenCount(claim.tokens, other.tokens);
  const overlap = shared / Math.max(1, Math.min(claim.tokens.size, other.tokens.size));
  if (
    shared < CLAIM_MATCH_MIN_SHARED ||
    overlap < CLAIM_MATCH_MIN_OVERLAP ||
    differentPeriods(yearsOf(claim.numbers), yearsOf(other.numbers)) ||
    differentPeriods(monthsOf(claim.text), monthsOf(other.text))
  ) {
    return null;
  }
  const units = commonUnits(claim, other);
  if (units.length === 0) {
    return sharesYearOnly(claim, other) ? EvidenceRelation.SUPPORTS : null;
  }
  if (units.some(({ ours, theirs }) => ours.some((a) => theirs.some((b) => sameFigure(a, b))))) {
    return EvidenceRelation.SUPPORTS;
  }
  const closeEnough =
    shared >= CLAIM_CONTRADICT_MIN_SHARED &&
    overlap >= CLAIM_CONTRADICT_MIN_OVERLAP &&
    !hasBoundWording(claim.text) &&
    !hasBoundWording(other.text);
  return closeEnough && units.some(({ ours, theirs }) => isConflict(ours, theirs))
    ? EvidenceRelation.CONTRADICTS
    : null;
}

/** One figure on each side, near enough in size to be two measures of one thing. */
function isConflict(ours: readonly number[], theirs: readonly number[]): boolean {
  const [mine] = ours;
  const [other] = theirs;
  if (ours.length !== 1 || theirs.length !== 1 || mine === undefined || other === undefined) {
    return false;
  }
  const [low, high] = [Math.abs(mine), Math.abs(other)].sort((a, b) => a - b);
  return (high ?? 0) <= (low ?? 0) * CLAIM_CONTRADICT_MAX_RATIO;
}

/** Whether both report a figure of one unit. */
export function reportCommonUnit(left: ClaimSentence, right: ClaimSentence): boolean {
  return commonUnits(left, right).length > 0;
}

/**
 * Two figures code would call a disagreement: one per side in a shared unit, near
 * enough in size, no bound wording, and not about different months or years.
 */
export function figuresConflict(left: ClaimSentence, right: ClaimSentence): boolean {
  return (
    !differentPeriods(yearsOf(left.numbers), yearsOf(right.numbers)) &&
    !differentPeriods(monthsOf(left.text), monthsOf(right.text)) &&
    !hasBoundWording(left.text) &&
    !hasBoundWording(right.text) &&
    commonUnits(left, right).some(
      ({ ours, theirs }) =>
        !ours.some((a) => theirs.some((b) => sameFigure(a, b))) && isConflict(ours, theirs),
    )
  );
}

function sharesYearOnly(claim: ClaimSentence, other: ClaimSentence): boolean {
  const theirs = yearsOf(other.numbers);
  return (
    figuresByUnit(claim.numbers).size === 0 &&
    yearsOf(claim.numbers).some((year) => theirs.includes(year))
  );
}

/** Whether two sentences report one and the same figure (same unit and value, or same year). */
export function sharesFigure(left: ClaimSentence, right: ClaimSentence): boolean {
  return left.numbers.some((a) =>
    right.numbers.some((b) => a.unit === b.unit && sameFigure(a.value, b.value)),
  );
}

/** The distinct figures of one sentence for a given set of units, as short strings (`24.1%`, `8849 m`). */
export function figureLabels(sentence: ClaimSentence, units: ReadonlySet<string>): string[] {
  return [...figuresByUnit(sentence.numbers)].flatMap(([unit, values]) =>
    units.has(unit)
      ? values.map((value) => (unit === '%' ? `${String(value)}%` : `${String(value)} ${unit}`))
      : [],
  );
}

/** Units of a claim sentence that a figure can be compared on. */
export function unitsOf(sentence: ClaimSentence): Set<string> {
  return new Set(figuresByUnit(sentence.numbers).keys());
}
