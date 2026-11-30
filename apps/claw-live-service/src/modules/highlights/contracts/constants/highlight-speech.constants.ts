/** One opening quote or bracket: it belongs to the word after it. A single class, so it is linear. */
export const HIGHLIGHT_OPENING_PUNCTUATION_PATTERN = /^[\p{Ps}\p{Pi}]$/u;

/**
 * Characters of one transcript line that a prompt reads. A line is a chunk of at most 29 s: fast
 * speech runs to about 700 characters, so this never cuts a real line. Each prompt's own budget
 * still bounds the whole.
 */
export const HIGHLIGHT_SPEECH_LINE_MAX_CHARS = 1_000;
