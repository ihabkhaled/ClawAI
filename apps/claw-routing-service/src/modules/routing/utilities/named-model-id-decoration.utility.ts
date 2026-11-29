import { NAMED_MODEL_WHITESPACE } from '../constants/named-model-directive.constants';
import {
  NAMED_MODEL_ID_DATE_STAMP_GROUPS,
  NAMED_MODEL_ID_SPLIT_DATE_GROUPS,
  NAMED_MODEL_ID_TRAILING_WORDS,
} from '../constants/named-model-request.constants';

function isWhitespace(character: string): boolean {
  return NAMED_MODEL_WHITESPACE.test(character);
}

/** Where the run of whitespace that ends at `end` starts, or -1 when none ends there. */
function whitespaceRunStart(text: string, end: number): number {
  let start = end;
  while (start > 0 && isWhitespace(text.charAt(start - 1))) {
    start -= 1;
  }
  return start === end ? -1 : start;
}

/** Where the `length` ASCII digits that end at `end` start, or -1 when they are not all digits. */
function digitGroupStart(text: string, end: number, length: number): number {
  const start = end - length;
  if (start < 0) {
    return -1;
  }
  for (let index = start; index < end; index += 1) {
    const character = text.charAt(index);
    if (character < '0' || character > '9') {
      return -1;
    }
  }
  return start;
}

/**
 * `text` without a trailing date, or unchanged: digit groups of the given lengths,
 * read from the end, each one preceded by whitespace. `[2, 2, 4]` takes off
 * " 2024 08 06". This is what `/\s+\d{4}\s+\d{2}\s+\d{2}$/u` replaced with nothing.
 */
function stripTrailingDigitGroups(text: string, lengthsFromEnd: readonly number[]): string {
  let end = text.length;
  for (const length of lengthsFromEnd) {
    const digitsStart = digitGroupStart(text, end, length);
    const runStart = digitsStart === -1 ? -1 : whitespaceRunStart(text, digitsStart);
    if (runStart === -1) {
      return text;
    }
    end = runStart;
  }
  return text.slice(0, end);
}

/** `text` without a trailing " latest" / " preview" / ...: the last word, whole, after whitespace. */
function stripTrailingWord(text: string): string {
  let wordStart = text.length;
  while (wordStart > 0 && !isWhitespace(text.charAt(wordStart - 1))) {
    wordStart -= 1;
  }
  const isDecoration =
    wordStart > 0 && NAMED_MODEL_ID_TRAILING_WORDS.includes(text.slice(wordStart));
  return isDecoration ? text.slice(0, whitespaceRunStart(text, wordStart)) : text;
}

/**
 * The phrase after each decoration is taken off the end, one after the other, in the
 * order the patterns were applied: the date stamp, the date with separators, then the
 * trailing word. Each entry builds on the one before it.
 *
 * Three patterns anchored with `$` did this before
 * (`/\s+\d{8}$/u`, `/\s+\d{4}\s+\d{2}\s+\d{2}$/u`,
 * `/\s+(?:latest|preview|exp|experimental|cloud)$/u`): each retried its leading
 * `\s+` from every position inside a long whitespace run that did not end the
 * phrase, so a run of 200,000 spaces cost the square of its length (18 s, measured
 * 2026-11-29). This reads the end of the phrase once.
 */
export function modelIdDecorationSteps(phrase: string): string[] {
  const withoutDate = stripTrailingDigitGroups(phrase, NAMED_MODEL_ID_DATE_STAMP_GROUPS);
  const withoutSplitDate = stripTrailingDigitGroups(withoutDate, NAMED_MODEL_ID_SPLIT_DATE_GROUPS);
  return [withoutDate, withoutSplitDate, stripTrailingWord(withoutSplitDate)];
}
