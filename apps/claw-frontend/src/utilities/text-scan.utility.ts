import { LINE_TERMINATOR_CHARS } from '@/constants/markdown-scan.constants';

/**
 * True for one character a regular expression's `\s` matches. `trim` removes exactly that set
 * (white space and line terminators), so the answer is the engine's own, with no table to keep.
 */
export function isWhitespaceChar(char: string): boolean {
  return char.length === 1 && char.trim().length === 0;
}

/** True for a character that ends a line for a regex's multiline `^` and `$`, and that `.` skips. */
export function isLineTerminatorChar(char: string): boolean {
  return LINE_TERMINATOR_CHARS.has(char);
}

/** The index of the first character at or after `from` that is not whitespace (the length at the end). */
export function skipWhitespace(text: string, from: number): number {
  let index = from;
  while (index < text.length && isWhitespaceChar(text.charAt(index))) {
    index += 1;
  }
  return index;
}

/** The length of the run of characters `accepts` takes, starting at `from`. */
export function runLength(text: string, from: number, accepts: (char: string) => boolean): number {
  let index = from;
  while (index < text.length && accepts(text.charAt(index))) {
    index += 1;
  }
  return index - from;
}

/** True when a line terminator sits at or after `from`: `.*$` cannot reach the end from there. */
export function hasLineTerminatorFrom(text: string, from: number): boolean {
  for (let index = from; index < text.length; index += 1) {
    if (isLineTerminatorChar(text.charAt(index))) {
      return true;
    }
  }
  return false;
}
