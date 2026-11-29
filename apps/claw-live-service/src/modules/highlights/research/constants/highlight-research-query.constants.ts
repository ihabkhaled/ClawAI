// What a search query may be before it leaves live-service for a search provider.

export const HIGHLIGHT_QUERY_MAX_CHARS = 120;
export const HIGHLIGHT_QUERY_MAX_WORDS = 14;
export const HIGHLIGHT_QUERY_MIN_CHARS = 3;
/** A longer word is a secret or a token, unless it is written without spaces. */
export const HIGHLIGHT_QUERY_MAX_WORD_CHARS = 40;
export const HIGHLIGHT_SPACELESS_SCRIPT_PATTERN =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
/**
 * A run that starts with a digit and holds only digits and phone punctuation. One class and one
 * repeat, so it is linear; the digits in it are counted in code.
 */
export const HIGHLIGHT_NUMBER_RUN_PATTERN = /\p{Nd}[\p{Nd} ().+-]*/gu;
/** This many digits in one run is a phone, card or account number, never a search term. */
export const HIGHLIGHT_LONG_NUMBER_DIGITS = 7;
/** A word with no letter and no digit is leftover punctuation. */
export const HIGHLIGHT_QUERY_WORD_PATTERN = /[\p{L}\p{N}]/u;
/** Search operators and what is left of an address. */
export const HIGHLIGHT_QUERY_OPERATOR_PATTERN = /(?:site|inurl|intitle|filetype|cache):|:\/\/|@/giu;
