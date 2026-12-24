/** Arabic-Indic (U+0660) and Persian (U+06F0) digits. */
export const EASTERN_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/gu;

/** The Arabic decimal and thousands separators. */
export const ARABIC_DECIMAL_SEPARATOR = '\u066B';
export const ARABIC_THOUSANDS_SEPARATOR = '\u066C';

/** Space, no-break space and narrow no-break space, used to group thousands. */
export const GROUPING_SPACES = /[ \u00A0\u202F]/gu;

/** A signed run of digits and separators; nothing a spreadsheet could run. */
export const LOCALE_NUMBER_SHAPE = /^[+\-\u2212]?\d[\d.,' \u00A0\u202F]*$/u;

/** The first group of a grouped integer is 1 to 3 digits; every later one is exactly 3. */
export const THOUSANDS_HEAD = /^[1-9]\d{0,2}$/u;
export const THOUSANDS_GROUP = /^\d{3}$/u;

/** Four dot-separated groups of up to three digits: an address, unless a group is above 255. */
export const IP_ADDRESS_SHAPE = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/u;
// invariant(wire): the largest value of one IPv4 group
export const IP_GROUP_MAX = 255;

// invariant(wire): the shortest phone number written with its country code (E.164 practice)
export const PHONE_MIN_DIGITS = 7;
// invariant(wire): from nine digits on, groups of three split by spaces may be a phone number
export const SPACED_PHONE_MIN_DIGITS = 9;

/** Excel keeps 15 significant digits; a longer number stays text so no digit changes. */
export const MAX_EXACT_DIGITS = 15;
