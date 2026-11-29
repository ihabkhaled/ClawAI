import { caseFoldedWordEnd } from '../../../common/utilities/case-fold.utility';
import {
  NAMED_MODEL_DIRECTIVE_HEAD,
  NAMED_MODEL_MENTION_HEAD,
  NAMED_MODEL_MENTION_OPTIONAL_WORDS,
  NAMED_MODEL_NAME_END,
  NAMED_MODEL_NAME_SEPARATOR_RUN,
  NAMED_MODEL_NAME_TRAILER,
  NAMED_MODEL_WORD_HEAD_OPTIONAL_WORDS,
} from '../constants/named-model-directive.constants';
import type { NamedModelDirectiveSpan } from '../types/named-model-request.types';

/** Where a sticky `pattern` match starting at `index` ends, or -1. */
function stickyMatchEnd(pattern: RegExp, text: string, index: number): number {
  pattern.lastIndex = index;
  const match = pattern.exec(text);
  return match === null ? -1 : index + match[0].length;
}

/**
 * Every place the model name may start after a head, in the order the old
 * pattern's backtracking tried them: each optional word is first taken, then
 * left out, depth first.
 */
function collectNameStarts(
  text: string,
  index: number,
  optionalWords: readonly RegExp[],
  starts: number[],
): void {
  const [first, ...rest] = optionalWords;
  if (first === undefined) {
    if (!starts.includes(index)) {
      starts.push(index);
    }
    return;
  }
  const taken = stickyMatchEnd(first, text, index);
  if (taken !== -1) {
    collectNameStarts(text, taken, rest, starts);
  }
  collectNameStarts(text, index, rest, starts);
}

/** Where the name's words end when they start at `index`, or -1. */
function nameEnd(text: string, index: number, words: readonly string[]): number {
  let position = index;
  for (const [order, word] of words.entries()) {
    if (order > 0) {
      position = stickyMatchEnd(NAMED_MODEL_NAME_SEPARATOR_RUN, text, position);
      if (position === -1) {
        return -1;
      }
    }
    position = caseFoldedWordEnd(text, position, word);
    if (position === -1) {
      return -1;
    }
  }
  return stickyMatchEnd(NAMED_MODEL_NAME_END, text, position);
}

/**
 * Where "use nano banana to", "ask grok", "@veo" sits in `message`: the first
 * directive followed by `phrase`'s words, the "the" / "model" between them, and a
 * trailing "to" / ":" / "," / "-" / "—". The same span the per-phrase pattern
 * `(?:directive)(?:the\s+)?(?:model\s+)?w1[-_./:\s]+w2…(?![\p{L}\p{N}])(?:\s*(?:to|:|,|-|—))?`
 * (flags `iu`) found, without building a pattern from the phrase.
 *
 * `phrase` is a normalised phrase (`normaliseModelPhrase`): words separated by
 * spaces, none holding a separator character, which is what makes each step
 * deterministic. Every step starts where the previous one ended, so the cost is
 * linear in the message.
 */
export function findNamedModelDirectiveSpan(
  message: string,
  phrase: string,
): NamedModelDirectiveSpan | null {
  const words = phrase.split(' ').filter((word) => word.length > 0);
  for (const head of message.matchAll(NAMED_MODEL_DIRECTIVE_HEAD)) {
    const start = head.index;
    const optionalWords =
      head[0] === NAMED_MODEL_MENTION_HEAD
        ? NAMED_MODEL_MENTION_OPTIONAL_WORDS
        : NAMED_MODEL_WORD_HEAD_OPTIONAL_WORDS;
    const starts: number[] = [];
    collectNameStarts(message, start + head[0].length, optionalWords, starts);
    for (const nameStart of starts) {
      const end = nameEnd(message, nameStart, words);
      if (end !== -1) {
        const trailer = stickyMatchEnd(NAMED_MODEL_NAME_TRAILER, message, end);
        return { start, end: trailer === -1 ? end : trailer };
      }
    }
  }
  return null;
}
