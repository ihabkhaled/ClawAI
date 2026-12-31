/**
 * Markdown is written for scripts with spaces between words. These are the two places where Chinese,
 * Japanese, Korean, Arabic and Persian text breaks that assumption.
 */

/**
 * Sentence punctuation that never belongs to a web address written into a sentence. GFM only trims
 * ASCII punctuation from a bare link, so without this the rest of the sentence became the link.
 * Ideographic and full-width marks, then the Arabic comma, semicolon, question mark and full stop.
 */
export const BARE_LINK_BOUNDARY_PATTERN =
  /[\u3001\u3002\uFF0C\uFF0E\uFF01\uFF1A\uFF1B\uFF1F\uFF08\uFF09\u300A-\u3011\u060C\u061B\u061F\u06D4]/u;

/**
 * `**words**` that CommonMark left as typed. Its rule for where bold may open and close expects
 * spaces between words, so `**注意：**这是` prints the stars. The run is bounded to stay linear.
 */
export const UNPARSED_BOLD_PATTERN = /\*\*(?![\s*])([^*\n]{1,500}?)(?<![\s*])\*\*/gu;

/** Chinese, Japanese and Korean letters and their punctuation: the text written without spaces. */
export const CJK_CHARACTER_PATTERN =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\uFF00-\uFF65]/u;
