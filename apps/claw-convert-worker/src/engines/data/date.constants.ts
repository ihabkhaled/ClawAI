/** Languages whose month names are read in a date: the app's own, Gregorian names only. */
export const MONTH_LOCALES = [
  'en',
  'ar',
  'de',
  'es',
  'fa',
  'fr',
  'hi',
  'it',
  'pt',
  'ru',
  'th',
] as const;

/** A time at the end of a date: `14:30`, `9:05:00.000Z`, `1:05 PM`, `1:05 م`. */
// Bounded: digits are counted and the rest is literal.
// eslint-disable-next-line security/detect-unsafe-regex
export const CLOCK = /(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)? ?([ap]\.?m\.?|[صم])?Z?$/i;

export const ISO_DAY = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/;
export const NUMERIC_DAY = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/;

/** `12 Jan 2024`, `12-Jan-2024`, `12 de enero de 2024`. */
export const NAMED_DAY =
  /^(\d{1,2})\.?[ -](?:de )?([\p{L}\p{M}]{2,20}\.?)[ ,-]{1,2}(?:de )?(\d{4})$/iu;
/** `January 12, 2024`. */
export const NAMED_MONTH = /^([\p{L}\p{M}]{2,20}\.?) (\d{1,2}),? (\d{4})$/u;
