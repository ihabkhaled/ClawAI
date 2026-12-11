/** The most interim bubbles one answer keeps (ADR-289). The web shows no more than this. */
export const ANSWER_SEGMENT_MAX_COUNT = 10;

/** The longest text one interim bubble keeps. */
export const ANSWER_SEGMENT_MAX_CHARS = 8_000;

/** A cut that ends in half of a surrogate pair is not valid text for a JSON column. */
export const TRAILING_HIGH_SURROGATE_PATTERN = /[\uD800-\uDBFF]$/u;
