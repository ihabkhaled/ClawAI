/**
 * IBAN length per country (ISO 13616): the SWIFT IBAN registry, plus the African and Middle East
 * countries that issue IBAN-format numbers before joining it (Iran, Morocco, the CFA franc zones).
 * A grouped number (`DE89 3704 0044 0532 0130 00`) counts as an IBAN only when it has exactly its
 * country's length and passes the mod-97 check, so a phone, invoice or order number never matches.
 */
export const IBAN_LENGTH_BY_COUNTRY: ReadonlyMap<string, number> = new Map([
  ['AD', 24],
  ['AE', 23],
  ['AL', 28],
  ['AO', 25],
  ['AT', 20],
  ['AZ', 28],
  ['BA', 20],
  ['BE', 16],
  ['BF', 28],
  ['BG', 22],
  ['BH', 22],
  ['BI', 27],
  ['BJ', 28],
  ['BR', 29],
  ['BY', 28],
  ['CF', 27],
  ['CG', 27],
  ['CH', 21],
  ['CI', 28],
  ['CM', 27],
  ['CR', 22],
  ['CV', 25],
  ['CY', 28],
  ['CZ', 24],
  ['DE', 22],
  ['DJ', 27],
  ['DK', 18],
  ['DO', 28],
  ['DZ', 26],
  ['EE', 20],
  ['EG', 29],
  ['ES', 24],
  ['FI', 18],
  ['FK', 18],
  ['FO', 18],
  ['FR', 27],
  ['GA', 27],
  ['GB', 22],
  ['GE', 22],
  ['GI', 23],
  ['GL', 18],
  ['GQ', 27],
  ['GR', 27],
  ['GT', 28],
  ['GW', 25],
  ['HN', 28],
  ['HR', 21],
  ['HU', 28],
  ['IE', 22],
  ['IL', 23],
  ['IQ', 23],
  ['IR', 26],
  ['IS', 26],
  ['IT', 27],
  ['JO', 30],
  ['KM', 27],
  ['KW', 30],
  ['KZ', 20],
  ['LB', 28],
  ['LC', 32],
  ['LI', 21],
  ['LT', 20],
  ['LU', 20],
  ['LV', 21],
  ['LY', 25],
  ['MA', 28],
  ['MC', 27],
  ['MD', 24],
  ['ME', 22],
  ['MG', 27],
  ['MK', 19],
  ['ML', 28],
  ['MN', 20],
  ['MR', 27],
  ['MT', 31],
  ['MU', 30],
  ['MZ', 25],
  ['NE', 28],
  ['NI', 28],
  ['NL', 18],
  ['NO', 15],
  ['OM', 23],
  ['PK', 24],
  ['PL', 28],
  ['PS', 29],
  ['PT', 25],
  ['QA', 29],
  ['RO', 24],
  ['RS', 22],
  ['RU', 33],
  ['SA', 24],
  ['SC', 31],
  ['SD', 18],
  ['SE', 24],
  ['SI', 19],
  ['SK', 24],
  ['SM', 27],
  ['SN', 28],
  ['SO', 23],
  ['ST', 25],
  ['SV', 28],
  ['TD', 27],
  ['TG', 28],
  ['TL', 23],
  ['TN', 24],
  ['TR', 26],
  ['UA', 29],
  ['VA', 22],
  ['VG', 24],
  ['XK', 20],
  ['YE', 30],
]);

/** What may stand between two groups of a printed IBAN: one space, a no-break or thin space, or a hyphen. */
export const IBAN_GROUP_SEPARATORS: ReadonlySet<string> = new Set([
  ' ',
  '\u00A0',
  '\u2009',
  '\u202F',
  '-',
]);
/** Country code and check digits, written together at the start (`DE89`). */
export const IBAN_PREFIX_LENGTH = 4;
export const IBAN_COUNTRY_LENGTH = 2;
/** One character of an IBAN body, and the ASCII word character that `\b` reads at its edges. */
export const IBAN_BODY_CHARACTER = /^[A-Z0-9]$/u;
export const IBAN_COUNTRY_LETTER = /^[A-Z]$/u;
export const IBAN_CHECK_DIGIT = /^[0-9]$/u;
export const IBAN_EDGE_WORD_CHARACTER = /^\w$/u;
/** ISO 7064 MOD 97-10: letters count as 10 to 35 (`A` is code 65); a valid number leaves 1. */
export const IBAN_MODULUS = 97;
export const IBAN_VALID_REMAINDER = 1;
export const IBAN_LETTER_VALUE_OFFSET = 55;
export const IBAN_CHECK_DIGITS_MIN = 2;
export const IBAN_CHECK_DIGITS_MAX = 98;
export const DECIMAL_BASE = 10;
export const TWO_DIGIT_BASE = 100;
