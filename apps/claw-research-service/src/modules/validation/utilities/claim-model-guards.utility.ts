import {
  CLAIM_MODEL_ARABIC_MAYBE_PATTERN,
  CLAIM_MODEL_ATTRIBUTION_PHRASES,
  CLAIM_MODEL_ATTRIBUTION_WORDS,
  CLAIM_MODEL_DECIMAL_COMMA_PATTERN,
  CLAIM_MODEL_DIGIT_GROUP_PATTERN,
  CLAIM_MODEL_DIGITS_PATTERN,
  CLAIM_MODEL_HEDGE_PHRASES,
  CLAIM_MODEL_HEDGE_WORDS,
  CLAIM_MODEL_LOWER_MAY_PATTERN,
} from '../constants/claim-model.constants';
import { trimTrailing } from '../../../common/utilities/trim-trailing.utility';
import { CLAIM_MONTH_WORDS } from '../constants/claim.constants';
import { EvidenceRelation } from '../enums/evidence-relation.enum';
import { figuresConflict, reportCommonUnit, sharesFigure } from './claim-compare.utility';
import { numbersOf } from './claim-numbers.utility';
import {
  claimTokensOf,
  foldDigits,
  hasBoundWording,
  hasRefutationWording,
  normaliseText,
  wordsOf,
} from './research-text.utility';
import type { ClaimSentence } from '../types/validation.types';

/** Whether a sentence states a possibility, a plan or hearsay rather than a fact. */
export function isHedged(text: string): boolean {
  const normalised = normaliseText(text);
  return (
    CLAIM_MODEL_LOWER_MAY_PATTERN.test(text) ||
    CLAIM_MODEL_ARABIC_MAYBE_PATTERN.test(normalised) ||
    wordsOf(normalised).some((word) => CLAIM_MODEL_HEDGE_WORDS.has(word)) ||
    CLAIM_MODEL_HEDGE_PHRASES.some((phrase) => normalised.includes(phrase))
  );
}

/** Whether a sentence says who states or denies what it reports. */
export function isAttributed(text: string): boolean {
  const normalised = normaliseText(text);
  return (
    wordsOf(normalised).some((word) => CLAIM_MODEL_ATTRIBUTION_WORDS.has(word)) ||
    CLAIM_MODEL_ATTRIBUTION_PHRASES.some((phrase) => normalised.includes(phrase))
  );
}

/**
 * Every number a sentence states, a named month as its number, sorted: two
 * statements of one fact carry the same list in any language.
 */
export function numeralsOf(text: string): string[] {
  const folded = foldDigits(text.normalize('NFKC'))
    .replaceAll(CLAIM_MODEL_DIGIT_GROUP_PATTERN, '')
    .replaceAll(CLAIM_MODEL_DECIMAL_COMMA_PATTERN, '.');
  const digits = [...folded.matchAll(CLAIM_MODEL_DIGITS_PATTERN)].map(([run]) =>
    numeralOf(trimTrailing(run, '.')),
  );
  const months = wordsOf(normaliseText(text)).flatMap((word) => {
    const month = CLAIM_MONTH_WORDS.get(word);
    return month === undefined ? [] : [String(month)];
  });
  return [...digits, ...months].sort((left, right) => left.localeCompare(right));
}

/** "03" and "3" are one number; a version or dotted date ("3.2.1") stays as written. */
function numeralOf(run: string): string {
  const value = Number(run);
  return Number.isFinite(value) ? String(value) : run;
}

function hasUnitFigure(sentence: ClaimSentence): boolean {
  return sentence.numbers.some((number) => number.unit !== null);
}

function comparable(text: string): ClaimSentence {
  return {
    itemId: '',
    clusterId: '',
    text,
    tokens: claimTokensOf(text),
    numbers: numbersOf(text),
  };
}

/**
 * What code can still check about a pair a model matched. It can only refuse a
 * pair, never create or strengthen one. SAME needs the same numbers (a number only
 * one side states is a detail the other does not confirm), the same figure where
 * both report one unit, and denial wording on both sides or neither. OPPOSITE
 * needs no bound wording and, where both report one unit, code's own figure rule.
 */
export function codeAllowsPair(left: string, right: string, relation: EvidenceRelation): boolean {
  if (normaliseText(left) === normaliseText(right) || isHedged(left) || isHedged(right)) {
    return false;
  }
  const first = comparable(left);
  const second = comparable(right);
  // Figures in two units ("5 km", "3.1 miles") may be one measure converted or two: code cannot tell.
  if (hasUnitFigure(first) && hasUnitFigure(second) && !reportCommonUnit(first, second)) {
    return false;
  }
  if (relation === EvidenceRelation.CONTRADICTS) {
    return (
      !hasBoundWording(left) &&
      !hasBoundWording(right) &&
      (!reportCommonUnit(first, second) || figuresConflict(first, second))
    );
  }
  return (
    isAttributed(left) === isAttributed(right) &&
    hasRefutationWording(left) === hasRefutationWording(right) &&
    hasBoundWording(left) === hasBoundWording(right) &&
    numeralsOf(left).join(' ') === numeralsOf(right).join(' ') &&
    (!reportCommonUnit(first, second) || sharesFigure(first, second))
  );
}
