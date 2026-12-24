import { normalizeFileText } from '../utilities/file-normalize.utility';
import { FILE_EXTRA_VERBS } from './file-format-aliases.constants';
import {
  FILE_INTENT_CREATE_VERBS,
  FILE_INTENT_DELIVERY_VERBS,
  FILE_INTENT_STRONG_WORDS,
} from './file-intent.constants';
import {
  FILE_AS_WORDS,
  FILE_COMPLAINT_PHRASES,
  FILE_CONVERTING_VERBS,
  FILE_GAP_WORDS,
  FILE_QUESTION_PHRASES,
} from './file-mention.constants';
import { FILE_ALL_TERMS } from './file-terms.constants';

/** The word lists the mention rules read, already normalised and without repeats. */
function normalizedSet(words: readonly string[]): ReadonlySet<string> {
  return new Set(words.map(normalizeFileText));
}

/** Format names and the words for "file" and "document". */
export const FILE_NAME_SET = normalizedSet([
  ...FILE_ALL_TERMS.map(([term]) => term),
  ...FILE_INTENT_STRONG_WORDS,
]);
export const FILE_VERB_SET = normalizedSet([
  ...FILE_INTENT_CREATE_VERBS,
  ...FILE_INTENT_DELIVERY_VERBS,
  ...FILE_EXTRA_VERBS,
]);
export const FILE_CONVERTING_VERB_SET = normalizedSet([
  ...FILE_CONVERTING_VERBS,
  ...FILE_INTENT_DELIVERY_VERBS,
  ...FILE_EXTRA_VERBS,
]);
export const FILE_QUESTION_SET = normalizedSet(FILE_QUESTION_PHRASES);
export const FILE_COMPLAINT_SET = normalizedSet(FILE_COMPLAINT_PHRASES);
export const FILE_AS_WORD_SET = normalizedSet(FILE_AS_WORDS);
export const FILE_GAP_WORD_SET = normalizedSet(FILE_GAP_WORDS);

// invariant(math): a verb and its format are at most three small words apart, as in "turn it into a pdf"
export const FILE_MAX_GAP_WORDS = 3;
// invariant(math): the longest run of characters those small words may take
export const FILE_MAX_GAP_CHARS = 32;
