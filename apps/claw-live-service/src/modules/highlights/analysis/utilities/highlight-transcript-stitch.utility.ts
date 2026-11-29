import {
  HIGHLIGHT_STITCH_MAX_CHARS,
  HIGHLIGHT_STITCH_MAX_WORDS,
  HIGHLIGHT_STITCH_MIN_CHARS,
  HIGHLIGHT_STITCH_MIN_WORDS,
} from '../constants/highlight-analysis.constants';

function comparable(tokens: readonly string[]): string {
  return tokens
    .map((token) => token.normalize('NFKC').toLowerCase().replaceAll(/\p{P}/gu, ''))
    .join(' ');
}

/**
 * `next` without the words it repeats from the end of `previous`: two chunks that overlap by 1.5 s
 * both hear the same words. Text written without spaces is compared character by character.
 */
export function trimHighlightOverlap(previous: string, next: string): string {
  const spaced = previous.includes(' ') && next.includes(' ');
  const separator = spaced ? ' ' : '';
  const tail = spaced ? previous.split(' ') : [...previous];
  const head = spaced ? next.split(' ') : [...next];
  const max = spaced ? HIGHLIGHT_STITCH_MAX_WORDS : HIGHLIGHT_STITCH_MAX_CHARS;
  const min = spaced ? HIGHLIGHT_STITCH_MIN_WORDS : HIGHLIGHT_STITCH_MIN_CHARS;
  for (let length = Math.min(max, tail.length, head.length); length >= min; length -= 1) {
    if (comparable(tail.slice(-length)) === comparable(head.slice(0, length))) {
      return head.slice(length).join(separator).trim();
    }
  }
  return next;
}
