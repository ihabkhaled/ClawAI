import {
  DECIMAL_BASE,
  IBAN_BODY_CHARACTER,
  IBAN_CHECK_DIGIT,
  IBAN_CHECK_DIGITS_MAX,
  IBAN_CHECK_DIGITS_MIN,
  IBAN_COUNTRY_LENGTH,
  IBAN_COUNTRY_LETTER,
  IBAN_EDGE_WORD_CHARACTER,
  IBAN_GROUP_SEPARATORS,
  IBAN_LENGTH_BY_COUNTRY,
  IBAN_LETTER_VALUE_OFFSET,
  IBAN_MODULUS,
  IBAN_PREFIX_LENGTH,
  IBAN_VALID_REMAINDER,
  TWO_DIGIT_BASE,
} from '../constants/publication-iban.constants';
import { PUBLICATION_IBAN_PATTERN } from '../constants/publication-safety.constants';

/**
 * ISO 13616: the country's IBAN length, check digits 02 to 98, and remainder 1 when the number
 * (country and check digits moved to the end, letters as 10 to 35) is divided by 97.
 */
export function isValidIban(compact: string): boolean {
  const length = IBAN_LENGTH_BY_COUNTRY.get(compact.slice(0, IBAN_COUNTRY_LENGTH));
  if (length === undefined || compact.length !== length) return false;
  const check = Number(compact.slice(IBAN_COUNTRY_LENGTH, IBAN_PREFIX_LENGTH));
  if (!(check >= IBAN_CHECK_DIGITS_MIN && check <= IBAN_CHECK_DIGITS_MAX)) return false;
  const rearranged = compact.slice(IBAN_PREFIX_LENGTH) + compact.slice(0, IBAN_PREFIX_LENGTH);
  let remainder = 0;
  for (const character of rearranged) {
    remainder = IBAN_CHECK_DIGIT.test(character)
      ? (remainder * DECIMAL_BASE + Number(character)) % IBAN_MODULUS
      : (remainder * TWO_DIGIT_BASE + character.charCodeAt(0) - IBAN_LETTER_VALUE_OFFSET) %
        IBAN_MODULUS;
  }
  return remainder === IBAN_VALID_REMAINDER;
}

/** Two capital letters and two digits at a word edge (`\b`, so a CJK or Arabic letter may touch it). */
function isIbanStart(text: string, index: number): boolean {
  return (
    IBAN_COUNTRY_LETTER.test(text.charAt(index)) &&
    IBAN_COUNTRY_LETTER.test(text.charAt(index + 1)) &&
    IBAN_CHECK_DIGIT.test(text.charAt(index + 2)) &&
    IBAN_CHECK_DIGIT.test(text.charAt(index + 3)) &&
    (index === 0 || !IBAN_EDGE_WORD_CHARACTER.test(text.charAt(index - 1)))
  );
}

/**
 * End of the grouped IBAN that starts at `start`, or -1: exactly the country's number of letters
 * and digits, in groups separated by ONE space or hyphen (the first group holds the country and
 * check digits), ending at a word edge, with a valid checksum. At most 67 characters are read.
 */
function groupedIbanEnd(text: string, start: number): number {
  const length = IBAN_LENGTH_BY_COUNTRY.get(text.slice(start, start + IBAN_COUNTRY_LENGTH));
  if (length === undefined) return -1;
  let compact = '';
  let index = start;
  let grouped = false;
  while (compact.length < length) {
    const character = text.charAt(index);
    if (IBAN_BODY_CHARACTER.test(character)) {
      compact += character;
    } else if (
      compact.length >= IBAN_PREFIX_LENGTH &&
      IBAN_GROUP_SEPARATORS.has(character) &&
      IBAN_BODY_CHARACTER.test(text.charAt(index + 1))
    ) {
      grouped = true;
    } else {
      return -1;
    }
    index += 1;
  }
  const atEdge = !IBAN_EDGE_WORD_CHARACTER.test(text.charAt(index));
  return grouped && atEdge && isValidIban(compact) ? index : -1;
}

function groupedIbanRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let index = 0;
  while (index < text.length) {
    const end = isIbanStart(text, index) ? groupedIbanEnd(text, index) : -1;
    if (end > index) {
      ranges.push([index, end]);
      index = end;
    } else {
      index += 1;
    }
  }
  return ranges;
}

/**
 * Every IBAN in the text, in order and without overlaps: an unbroken one by its shape (as before),
 * a grouped one (`EG38 0019 0005 ...`, `GB29-NWBK-...`) only when it passes the checks of
 * `isValidIban`. A grouped one and the unbroken shape of its first group start together; the
 * longer, whole number wins. One linear pass for each kind.
 */
export function findIbanRanges(text: string): Array<[number, number]> {
  const unbroken = [...text.matchAll(PUBLICATION_IBAN_PATTERN)].map((match): [number, number] => [
    match.index,
    match.index + match[0].length,
  ]);
  const ranges = [...unbroken, ...groupedIbanRanges(text)].sort(
    (a, b) => a[0] - b[0] || b[1] - a[1],
  );
  const kept: Array<[number, number]> = [];
  for (const range of ranges) {
    if (range[0] >= (kept.at(-1)?.[1] ?? 0)) kept.push(range);
  }
  return kept;
}

/** The text with these ranges turned into blanks (same length), so no other shape is read inside them. */
export function blankRanges(text: string, ranges: ReadonlyArray<[number, number]>): string {
  let output = '';
  let copied = 0;
  for (const [start, end] of ranges) {
    output += text.slice(copied, start) + ' '.repeat(end - start);
    copied = end;
  }
  return output + text.slice(copied);
}
