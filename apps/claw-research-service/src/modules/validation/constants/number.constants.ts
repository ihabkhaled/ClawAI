/**
 * A number, after digits are folded to ASCII: a digit, then digits and separators
 * (`.` `,` Arabic U+066B / U+066C, no-break spaces); trailing separators are trimmed.
 * One character class, so linear.
 */
export const CLAIM_NUMBER_PATTERN = /\d[\d.,\u066B\u066C\u00A0\u202F]*/gu;
/** The symbol or word right after a number: its unit, when known. */
export const UNIT_AFTER_PATTERN =
  /^[\s\u00A0\u202F-]{0,2}(%|\u066A|\$|\u20AC|\u00A3|\u00B0c|[\p{L}\p{M}]{1,14})/u;
/** A currency written before the number. */
export const CURRENCY_BEFORE_PATTERN = /(\$|\u20AC|\u00A3|usd|eur|gbp|egp|sar)\s{0,2}$/u;
/** Characters before a number read for a currency. */
export const CURRENCY_LOOKBEHIND_CHARS = 6;
/** Characters after a number read for a scale word and a unit. */
export const UNIT_LOOKAHEAD_CHARS = 40;

/** Words that multiply the number before them. */
export const NUMBER_SCALE_WORDS: ReadonlyMap<string, number> = new Map([
  ['thousand', 1e3],
  ['million', 1e6],
  ['millions', 1e6],
  ['billion', 1e9],
  ['billions', 1e9],
  ['trillion', 1e12],
  ['millionen', 1e6],
  ['milliarden', 1e9],
  ['milliards', 1e9],
  ['milliard', 1e9],
  ['millones', 1e6],
  ['milhões', 1e6],
  ['milioni', 1e6],
  ['miliardi', 1e9],
  ['миллион', 1e6],
  ['миллиона', 1e6],
  ['миллионов', 1e6],
  ['миллиард', 1e9],
  ['миллиардов', 1e9],
  ['مليون', 1e6],
  ['ملايين', 1e6],
  ['مليار', 1e9],
  ['مليارات', 1e9],
]);

/** Spellings of one unit. Only these units are compared: an unknown word is not a unit. */
export const UNIT_ALIASES: ReadonlyMap<string, string> = new Map([
  ['%', '%'],
  ['٪', '%'],
  ['percent', '%'],
  ['prozent', '%'],
  ['pourcent', '%'],
  ['процент', '%'],
  ['процента', '%'],
  ['процентов', '%'],
  ['بالمئة', '%'],
  ['بالمائة', '%'],
  ['$', 'usd'],
  ['usd', 'usd'],
  ['dollar', 'usd'],
  ['dollars', 'usd'],
  ['€', 'eur'],
  ['eur', 'eur'],
  ['euro', 'eur'],
  ['euros', 'eur'],
  ['£', 'gbp'],
  ['gbp', 'gbp'],
  ['egp', 'egp'],
  ['جنيه', 'egp'],
  ['جنيها', 'egp'],
  ['sar', 'sar'],
  ['ريال', 'sar'],
  ['ريالا', 'sar'],
  ['m', 'm'],
  ['metre', 'm'],
  ['metres', 'm'],
  ['meter', 'm'],
  ['meters', 'm'],
  ['metern', 'm'],
  ['mètres', 'm'],
  ['metros', 'm'],
  ['metri', 'm'],
  ['متر', 'm'],
  ['مترا', 'm'],
  ['أمتار', 'm'],
  ['метр', 'm'],
  ['метра', 'm'],
  ['метров', 'm'],
  ['km', 'km'],
  ['kilometres', 'km'],
  ['kilometers', 'km'],
  ['kilómetros', 'km'],
  ['ft', 'ft'],
  ['feet', 'ft'],
  ['foot', 'ft'],
  ['miles', 'mi'],
  ['kg', 'kg'],
  ['kilograms', 'kg'],
  ['tonnes', 't'],
  ['tons', 't'],
  ['hour', 'h'],
  ['hours', 'h'],
  ['heures', 'h'],
  ['horas', 'h'],
  ['stunden', 'h'],
  ['ساعة', 'h'],
  ['ساعات', 'h'],
  ['days', 'day'],
  ['jours', 'day'],
  ['días', 'day'],
  ['tage', 'day'],
  ['يوم', 'day'],
  ['أيام', 'day'],
  ['years', 'yr'],
  ['ans', 'yr'],
  ['años', 'yr'],
  ['jahre', 'yr'],
  ['سنة', 'yr'],
  ['people', 'people'],
  ['personnes', 'people'],
  ['personas', 'people'],
  ['شخص', 'people'],
  ['°c', 'c'],
  ['celsius', 'c'],
  ['gb', 'gb'],
  ['tb', 'tb'],
  ['mah', 'mah'],
  ['ghz', 'ghz'],
]);

/** A longer run of digits and separators is not a figure (a version list, junk). */
export const CLAIM_NUMBER_MAX_CHARS = 24;
/** "per hundred" written as two Arabic words after the number. */
export const ARABIC_PERCENT_PHRASES: readonly string[] = [
  'في المئة',
  'في المائة',
  'بالمئة',
  'بالمائة',
];
