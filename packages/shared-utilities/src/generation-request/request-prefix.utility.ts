import { MENTION_REQUEST_PREFIX_WORDS } from './generation-mention.constants';

/** The length of one greeting or politeness word and its separators at `start`, or 0. */
function prefixWordLength(text: string, start: number): number {
  for (const pattern of MENTION_REQUEST_PREFIX_WORDS) {
    pattern.lastIndex = start;
    if (pattern.test(text)) {
      return pattern.lastIndex - start;
    }
  }
  return 0;
}

/**
 * A request without the greetings and politeness it opens with: "hi, please can you draw a cat" ->
 * "draw a cat". The words are removed one after another from the start, each with the spaces,
 * commas, colons or dashes after it, exactly as the repeated pattern it replaces removed them.
 */
export function stripRequestPrefix(text: string): string {
  let end = 0;
  for (let length = prefixWordLength(text, end); length > 0; length = prefixWordLength(text, end)) {
    end += length;
  }
  return text.slice(end);
}
