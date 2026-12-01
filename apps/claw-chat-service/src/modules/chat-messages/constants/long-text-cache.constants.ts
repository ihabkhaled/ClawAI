/** Texts shorter than this are never remembered by `createLongTextCache`. */
export const LONG_TEXT_MIN_CHARS = 2000;
/** Most long texts one cache remembers. */
export const LONG_TEXT_CACHE_MAX_ENTRIES = 16;
/** Most characters of results one cache holds (the keys are the texts the turn already carries). */
export const LONG_TEXT_CACHE_MAX_RESULT_CHARS = 4_000_000;
