import { BMP_MAX_CODE_POINT } from '../constants/text-scan.constants';

/**
 * Trims made of loops instead of `^[...]+` / `[...]+$` regexes. An end-anchored character-class
 * regex is retried from every position of a run that does not reach the end, so a long run cost the
 * square of its length (CodeQL js/polynomial-redos; 2026-11-29: 15 to 20 s at 200,000 characters).
 * The predicate sees one code point at a time (a surrogate pair as one string), as a `u` regex does.
 */

function lengthAt(text: string, index: number): number {
  return (text.codePointAt(index) ?? 0) > BMP_MAX_CODE_POINT ? 2 : 1;
}

function lengthBefore(text: string, end: number): number {
  return end >= 2 && (text.codePointAt(end - 2) ?? 0) > BMP_MAX_CODE_POINT ? 2 : 1;
}

/** The text without its longest leading run of code points `isTrimmed` accepts. */
export function trimStartWhere(text: string, isTrimmed: (codePoint: string) => boolean): string {
  let start = 0;
  while (start < text.length) {
    const size = lengthAt(text, start);
    if (!isTrimmed(text.slice(start, start + size))) break;
    start += size;
  }
  return text.slice(start);
}

/** The text without its longest trailing run of code points `isTrimmed` accepts. */
export function trimEndWhere(text: string, isTrimmed: (codePoint: string) => boolean): string {
  let end = text.length;
  while (end > 0) {
    const size = lengthBefore(text, end);
    if (!isTrimmed(text.slice(end - size, end))) break;
    end -= size;
  }
  return text.slice(0, end);
}

/** Both runs removed, as `replaceAll(/^[...]+|[...]+$/gu, '')` did; a text made only of them becomes ''. */
export function trimWhere(text: string, isTrimmed: (codePoint: string) => boolean): string {
  return trimEndWhere(trimStartWhere(text, isTrimmed), isTrimmed);
}
