import {
  HIGHLIGHT_LONG_NUMBER_DIGITS,
  HIGHLIGHT_NUMBER_RUN_PATTERN,
  HIGHLIGHT_QUERY_MAX_CHARS,
  HIGHLIGHT_QUERY_MAX_WORD_CHARS,
  HIGHLIGHT_QUERY_MAX_WORDS,
  HIGHLIGHT_QUERY_MIN_CHARS,
  HIGHLIGHT_QUERY_OPERATOR_PATTERN,
  HIGHLIGHT_QUERY_WORD_PATTERN,
  HIGHLIGHT_SPACELESS_SCRIPT_PATTERN,
} from '../constants/highlight-research-query.constants';
import { cleanHighlightText, cutHighlightText } from './highlight-untrusted-text.utility';

/**
 * A query a model wrote from untrusted material, made safe to send out: no address (research reads
 * a URL found in an intent, so it could steer the crawler), no e-mail, no long number, no search
 * operator, no token. Null when nothing useful is left.
 */
export function sanitizeHighlightQuery(raw: string): string | null {
  const cleaned = cleanHighlightText(raw, HIGHLIGHT_QUERY_MAX_CHARS * 2)
    .replaceAll(HIGHLIGHT_QUERY_OPERATOR_PATTERN, ' ')
    .replaceAll(HIGHLIGHT_NUMBER_RUN_PATTERN, (run) =>
      (run.match(/\p{Nd}/gu)?.length ?? 0) >= HIGHLIGHT_LONG_NUMBER_DIGITS ? ' ' : run,
    );
  const words = cleaned
    .split(' ')
    .filter(
      (word) =>
        HIGHLIGHT_QUERY_WORD_PATTERN.test(word) &&
        (word.length <= HIGHLIGHT_QUERY_MAX_WORD_CHARS ||
          HIGHLIGHT_SPACELESS_SCRIPT_PATTERN.test(word)),
    )
    .slice(0, HIGHLIGHT_QUERY_MAX_WORDS);
  const query = cutHighlightText(words.join(' '), HIGHLIGHT_QUERY_MAX_CHARS).trim();
  return query.length >= HIGHLIGHT_QUERY_MIN_CHARS ? query : null;
}
