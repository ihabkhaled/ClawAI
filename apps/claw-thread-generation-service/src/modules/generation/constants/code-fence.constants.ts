/**
 * A reply wrapped whole in one code fence. `wholeCodeFenceBody` reads it with the same result as
 * the regex `^\s*```(?:label)?\s*\n([\s\S]*?)\n?```\s*$` (`iu`), which cost the square of a long
 * run of line breaks after an opening fence that never closes (2026-11-29: 7.8 s at 200,000).
 */
export const CODE_FENCE = '```';
export const CODE_FENCE_LINE_FEED = '\n';
/** The optional info word after the opening fence, read case-insensitively from its first characters. */
export const JSON_FENCE_LABEL = /^json/iu;
export const MARKDOWN_FENCE_LABEL = /^(?:markdown|md)/iu;
/** The longest label (`markdown`); the label test reads at most this many characters. */
export const CODE_FENCE_LABEL_MAX_CHARS = 8;
