/**
 * Characters trimmed from the ends of a name or title with `trimChars` / `trimEndChars` (a loop,
 * 2026-11-29). They were `[…]+$` regexes, quadratic on a long run that does not reach the end:
 * a 200,000-character run of spaces in a requested filename took about 19 s.
 */

/** A download filename loses leading and trailing hyphens, dots and spaces. */
export const DOWNLOAD_FILENAME_EDGE_CHARS = '-. ';

/** A filename base loses leading and trailing dots and spaces. */
export const FILENAME_BASE_EDGE_CHARS = '. ';

/** A title taken from the request loses its trailing punctuation. */
export const TITLE_TRAILING_PUNCTUATION = '.,;:!?';
