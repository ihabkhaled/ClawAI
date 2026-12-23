import {
  ARABIC_DECIMAL_SEPARATOR,
  ARABIC_THOUSANDS_SEPARATOR,
  EASTERN_DIGITS,
  GROUPING_SPACES,
  IP_ADDRESS_SHAPE,
  IP_GROUP_MAX,
  LOCALE_NUMBER_SHAPE,
  MAX_EXACT_DIGITS,
  PHONE_MIN_DIGITS,
  SPACED_PHONE_MIN_DIGITS,
  THOUSANDS_GROUP,
  THOUSANDS_HEAD,
} from '../constants/locale-number.constants';

/** Western digits and separators for Arabic-Indic, Persian and Arabic punctuation. */
export function toWesternNumberText(value: string): string {
  return value
    .trim()
    .replaceAll(EASTERN_DIGITS, (digit) => String((digit.codePointAt(0) ?? 0) % 16))
    .replaceAll(ARABIC_DECIMAL_SEPARATOR, '.')
    .replaceAll(ARABIC_THOUSANDS_SEPARATOR, "'");
}

/**
 * The decimal mark a column of values uses, or null when nothing in it says. "1.234,5" and "3,5"
 * prove a comma; "1,234.5" and "3.5" a dot; "1,234" alone proves nothing.
 */
export function columnDecimalMark(values: string[]): string | null {
  const marks = new Set<string>();
  for (const value of values) {
    const western = toWesternNumberText(value);
    const mark = LOCALE_NUMBER_SHAPE.test(western) ? provenDecimalMark(western) : null;
    if (mark !== null) {
      marks.add(mark);
    }
  }
  return marks.size === 1 ? ([...marks][0] ?? null) : null;
}

/**
 * The value as a plain number ("-1234.5") when it can be read one way only, else null and the cell
 * stays text: a leading zero, an unprovable separator, too many digits, an IP address or a phone
 * number are never guessed.
 */
export function parseLocaleNumber(value: string, decimalMark: string | null): string | null {
  const western = toWesternNumberText(value);
  if (!LOCALE_NUMBER_SHAPE.test(western) || isAddressOrPhone(western)) {
    return null;
  }
  const negative = western.startsWith('-') || western.startsWith('\u2212');
  const unsigned = /^[+\-\u2212]/u.test(western) ? western.slice(1) : western;
  const parts = splitParts(unsigned, decimalMark ?? provenDecimalMark(western));
  if (parts === null) {
    return null;
  }
  const [integer, fraction] = parts;
  const leadingZero = integer.length > 1 && integer.startsWith('0');
  if (leadingZero || integer.length + fraction.length > MAX_EXACT_DIGITS) {
    return null;
  }
  const decimals = fraction.length > 0 ? `.${fraction}` : '';
  return `${negative ? '-' : ''}${integer}${decimals}`;
}

/** "192.168.100.200", "+33 612 345 678", "+420601123456": digits that count nothing. */
function isAddressOrPhone(western: string): boolean {
  const isAddress =
    IP_ADDRESS_SHAPE.test(western) &&
    western.split('.').every((group) => Number(group) <= IP_GROUP_MAX);
  const isPhone =
    western.startsWith('+') &&
    provenDecimalMark(western) === null &&
    !western.includes(',') &&
    western.replaceAll(/\D/gu, '').length >= PHONE_MIN_DIGITS;
  return isAddress || isPhone;
}

function provenDecimalMark(western: string): string | null {
  const lastDot = western.lastIndexOf('.');
  const lastComma = western.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    return lastDot > lastComma ? '.' : ',';
  }
  const mark = lastDot >= 0 ? '.' : ',';
  const index = Math.max(lastDot, lastComma);
  if (index < 0 || western.indexOf(mark) !== index) {
    return null;
  }
  return western.length - index - 1 === 3 ? null : mark;
}

/** [integer digits, fraction digits], or null when the separators do not add up. */
function splitParts(unsigned: string, decimalMark: string | null): [string, string] | null {
  if (decimalMark === null) {
    return splitWithoutMark(unsigned);
  }
  const groupMark = decimalMark === '.' ? ',' : '.';
  const pieces = unsigned.split(decimalMark);
  if (pieces.length > 2) {
    return null;
  }
  const [head = '', fraction = ''] = pieces;
  if (pieces.length === 2 && !/^\d+$/u.test(fraction)) {
    return null;
  }
  const spaced = head.replaceAll(GROUPING_SPACES, "'").replaceAll("'", groupMark);
  const integer = /^\d+$/u.test(spaced) ? spaced : ungroup(spaced, groupMark);
  return integer === null ? null : [integer, fraction];
}

/**
 * Only unambiguous forms: digits, or several groups of one separator ("1,234,567"). Long groups split
 * by spaces ("601 123 456") are as likely a phone number, so they stay text.
 */
function splitWithoutMark(unsigned: string): [string, string] | null {
  if (/^\d+$/u.test(unsigned)) {
    return [unsigned, ''];
  }
  const separators = new Set(unsigned.replaceAll(/\d/gu, ''));
  if (separators.size !== 1 || unsigned.split(/\D/u).length < 3) {
    return null;
  }
  const separator = [...separators][0] ?? '';
  const spaced = separator.replace(GROUPING_SPACES, '') === '';
  if (spaced && unsigned.replaceAll(/\D/gu, '').length >= SPACED_PHONE_MIN_DIGITS) {
    return null;
  }
  const grouped = ungroup(unsigned, separator);
  return grouped === null ? null : [grouped, ''];
}

function ungroup(text: string, separator: string): string | null {
  const [head = '', ...groups] = text.split(separator);
  return groups.length > 0 &&
    THOUSANDS_HEAD.test(head) &&
    groups.every((group) => THOUSANDS_GROUP.test(group))
    ? [head, ...groups].join('')
    : null;
}
