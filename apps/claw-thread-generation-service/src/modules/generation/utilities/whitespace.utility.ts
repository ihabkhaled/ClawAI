import { WHITESPACE_CHARACTER } from '../constants/format-scan.constants';

/** True for one character that `\s` matches: spaces, tabs, line terminators, no-break and other Unicode blanks. */
export function isWhitespace(character: string): boolean {
  return WHITESPACE_CHARACTER.test(character);
}
