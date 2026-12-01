import {
  CONTRADICTION_DEFAULT_LANGUAGE,
  CONTRADICTION_KEYWORD_MAX,
  CONTRADICTION_KEYWORD_MIN,
  CONTRADICTION_MIN_DEPTH,
  CONTRADICTION_QUESTION_WORDS,
  CONTRADICTION_REPLACE_FROM_DEPTH,
  CONTRADICTION_SUFFIXES,
} from '../../../common/constants/contradiction.constants';
import { topicTokensOf } from '../../validation/utilities/research-text.utility';
import { normaliseQueryKey } from './query-expansion.utility';
import type { ContradictionQueryInput } from '../types/research-engine.types';

/**
 * Looks for counter-evidence (plan B5): one query "<topic words> fact check" in
 * the question's language. It lives INSIDE the depth budget: a free slot from
 * depth 2, and from depth 3 it may take the last planned slot. It never adds a
 * query, so it never adds spend.
 */
export function withContradictionQuery(input: ContradictionQueryInput): string[] {
  const planned = [...input.expansions];
  if (input.depth === null || input.depth < CONTRADICTION_MIN_DEPTH || input.cap <= 0) {
    return planned;
  }
  const query = contradictionQueryOf(input.primary, input.languages);
  const keys = new Set(planned.map((entry) => normaliseQueryKey(entry)));
  if (query === null || keys.has(normaliseQueryKey(query))) {
    return planned;
  }
  if (planned.length < input.cap) {
    return [...planned, query];
  }
  return input.depth >= CONTRADICTION_REPLACE_FROM_DEPTH
    ? [...planned.slice(0, input.cap - 1), query]
    : planned;
}

export function contradictionQueryOf(primary: string, languages: readonly string[]): string | null {
  const words = [...topicTokensOf(primary)].filter(
    (word) => !CONTRADICTION_QUESTION_WORDS.has(word),
  );
  if (words.length < CONTRADICTION_KEYWORD_MIN) {
    return null;
  }
  const language = languages.length === 1 ? (languages[0] ?? '') : '';
  const suffix =
    CONTRADICTION_SUFFIXES.get(language) ??
    CONTRADICTION_SUFFIXES.get(CONTRADICTION_DEFAULT_LANGUAGE) ??
    '';
  return `${words.slice(0, CONTRADICTION_KEYWORD_MAX).join(' ')} ${suffix}`.trim();
}
