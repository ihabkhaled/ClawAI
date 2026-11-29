// Character rules for text that is stored, shown and (for clip copy) sent to YouTube. Every
// pattern is one character class with no repeat, so each scan is linear.

/** Control characters and the line and paragraph separators. */
export const HIGHLIGHT_CONTROL_PATTERN = /[\p{Cc}\u2028\u2029]/gu;
/** The same without tab and line feed, for multi-line text. */
export const HIGHLIGHT_CONTROL_EXCEPT_NEWLINE_PATTERN = /(?![\t\n])[\p{Cc}\u2028\u2029]/gu;
/** YouTube refuses angle brackets in titles, descriptions and tags. */
export const HIGHLIGHT_ANGLE_BRACKET_PATTERN = /[<>]/u;

/** Raw input bounds, checked by the DTO before any rule scans the text. */
export const HIGHLIGHT_TITLE_INPUT_MAX_CHARS = 400;
export const HIGHLIGHT_DESCRIPTION_INPUT_MAX_CHARS = 5000;
export const HIGHLIGHT_TAGS_INPUT_MAX_CHARS = 2000;

export const HIGHLIGHT_VOTE_COMMENT_MAX_CHARS = 500;
