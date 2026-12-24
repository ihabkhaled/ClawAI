/** A number exactly as JSON writes one, exponent included. */
// Linear: each quantifier is separated by a literal.
// eslint-disable-next-line security/detect-unsafe-regex
export const DECIMAL_TEXT = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/** Sign, currency, digits with separators, exponent, then currency or percent, then a late sign. */
// Bounded: only texts up to AMOUNT_MAX_CHARS are tried.
export const AMOUNT =
  // eslint-disable-next-line security/detect-unsafe-regex
  /^([-+]?)(\p{L}{0,3}\.?\p{Sc}|[a-z]{3})? ?([-+]?)(\d[\d., ']*|[.,]\d+)(e[-+]?\d+)?(\p{Sc}|[a-z]{3}|%)?(-?)$/iu;

/** Thousands: groups of three, or the Indian 12,34,567. Same bound. */
// eslint-disable-next-line security/detect-unsafe-regex
export const GROUPED = /^[1-9]\d{0,2}(?:(?:[., ']\d{3})+|(?:,\d{2})+,\d{3})$/;

// invariant(math): no written amount is longer; a longer cell is text.
export const AMOUNT_MAX_CHARS = 64;

export const CURRENCY_CODES: ReadonlySet<string> = new Set(Intl.supportedValuesOf('currency'));
