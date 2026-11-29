import {
  FEEDBACK_LINE_TERMINATORS,
  FEEDBACK_WHITESPACE_CHARACTER,
} from '../constants/feedback-search-text.constants';

/**
 * Removes every blockquote marker: the same result as
 * `value.replaceAll(/^\s*>\s+/gm, '')`.
 *
 * `\s` also matches line breaks, so with the pattern every line start of a
 * blank run scanned to the end of the run again: 20,000 newlines took 165 ms
 * and 200,000 took 18 seconds. Every line start inside one whitespace run
 * reaches the same first non-space character and fails or matches the same
 * way, so the run is read once.
 */
export function stripBlockquoteMarkers(value: string): string {
  let output = '';
  let copied = 0;
  let index = 0;
  while (index < value.length) {
    if (index > 0 && !FEEDBACK_LINE_TERMINATORS.includes(value.charAt(index - 1))) {
      index += 1;
      continue;
    }
    const marker = whitespaceEnd(value, index);
    const end = value.charAt(marker) === '>' ? whitespaceEnd(value, marker + 1) : marker;
    if (end > marker + 1) {
      output += value.slice(copied, index);
      copied = end;
      index = end;
    } else {
      // No line start from here to `marker` can match: each reaches `marker` the same way.
      index = marker + 1;
    }
  }
  return output + value.slice(copied);
}

/** The index after the whitespace run that starts at `from`. */
function whitespaceEnd(value: string, from: number): number {
  let index = from;
  while (index < value.length && FEEDBACK_WHITESPACE_CHARACTER.test(value.charAt(index))) {
    index += 1;
  }
  return index;
}
