/** The last code point stored in one UTF-16 unit; a higher one is a surrogate pair. */
export const BMP_MAX_CODE_POINT = 0xffff;
/** One character that `\s` matches: spaces, tabs, line terminators, no-break and other Unicode blanks. */
export const WHITESPACE_CHARACTER = /^\s$/u;
