import {
  CLAIM_MAX_CANDIDATES_PER_SOURCE,
  CLAIM_MAX_SENTENCE_CHARS,
  CLAIM_MAX_SENTENCES_PER_SOURCE,
  CLAIM_MAX_SOURCE_CHARS,
  CLAIM_MIN_SENTENCE_CHARS,
  CLAIM_MIN_TOPIC_TOKENS,
} from '../constants/claim.constants';
import { TRANSCRIPT_MARKER_PATTERN } from '../../../common/constants/media-research.constants';
import { sharedTokenCount } from '../../research/utilities/thread-memory.utility';
import { numbersOf } from './claim-numbers.utility';
import { claimTokensOf, readableText, sentencesOf } from './research-text.utility';
import { CLAIM_QUESTION_END_PATTERN } from '../constants/claim-wording.constants';
import type { ClaimSentence, ValidationItem } from '../types/validation.types';

/** The sentences of one source that carry a comparable figure: only these can back or dispute a claim. */
export function claimSentencesOf(item: ValidationItem, clusterId: string): ClaimSentence[] {
  const found: ClaimSentence[] = [];
  for (const line of sentencesOf(readableText(item.snippet.slice(0, CLAIM_MAX_SOURCE_CHARS)))) {
    // A transcript line carries `[m:ss]`: the quote is the words after it.
    const text = line.replace(TRANSCRIPT_MARKER_PATTERN, '');
    if (
      text.length < CLAIM_MIN_SENTENCE_CHARS ||
      text.length > CLAIM_MAX_SENTENCE_CHARS ||
      CLAIM_QUESTION_END_PATTERN.test(text)
    ) {
      continue;
    }
    const numbers = numbersOf(text);
    if (numbers.length === 0) {
      continue;
    }
    const segment = item.segments?.find((entry) => entry.text.includes(text));
    found.push({
      itemId: item.id,
      clusterId,
      text,
      tokens: claimTokensOf(text),
      numbers,
      ...(segment === undefined ? {} : { timestampSec: segment.startSec }),
    });
    if (found.length >= CLAIM_MAX_SENTENCES_PER_SOURCE) {
      break;
    }
  }
  return found;
}

/** The sentences of one source worth assessing: the ones closest to the question, in page order on a tie. */
export function claimCandidatesOf(
  sentences: readonly ClaimSentence[],
  topic: ReadonlySet<string>,
  limit: number = CLAIM_MAX_CANDIDATES_PER_SOURCE,
): ClaimSentence[] {
  return sentences
    .map((sentence) => ({ sentence, shared: sharedTokenCount(topic, sentence.tokens) }))
    .filter(({ shared }) => shared >= CLAIM_MIN_TOPIC_TOKENS)
    .sort((left, right) => right.shared - left.shared)
    .slice(0, limit)
    .map(({ sentence }) => sentence);
}
