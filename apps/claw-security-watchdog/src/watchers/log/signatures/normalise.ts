/** Encodings are undone at most this many times: `%25252e` is opened, deeper nesting stays as typed. */
export const MAX_DECODE_DEPTH = 3;
/** nginx refuses a request line far below this, so nothing real is cut off. */
export const MAX_MATCHED_LENGTH = 16_384;

/** Separates the text as typed from its decoded form. Not whitespace, so no pattern reads across it by accident. */
const FORM_SEPARATOR = '\u0001';

/** The decoded half of a `matchableText` result. */
export function normalisedHalf(matchable: string): string {
  return matchable.slice(matchable.indexOf(FORM_SEPARATOR) + 1);
}

/**
 * Other spellings of `.`, `/` and `\` that a lax server reads as the real one: overlong UTF-8, the
 * full-width forms (`U+FF0E`, `U+FF0F`, `U+FF3C`) and the division and set-minus signs.
 */
const OVERLONG: readonly (readonly [RegExp, string])[] = [
  [/%c0%ae|%e0%80%ae|%ef%bc%8e|%uff0e/g, '.'],
  [/%c0%af|%e0%80%af|%ef%bc%8f|%uff0f|%u2215/g, '/'],
  [/%c1%9c|%e0%81%9c|%ef%bc%bc|%uff3c|%u2216/g, '\\'],
];

/**
 * `%xx`, the IIS form `%uxxxx`, the `\xXX` nginx writes for bytes it will not log as they are, and the
 * JSON escape of an ASCII character (`$`).
 */
const ENCODED = /%u([0-9a-f]{4})|%([0-9a-f]{2})|\\x([0-9a-f]{2})|\\u00([0-9a-f]{2})/g;

function decodeOnce(text: string): string {
  const widened = OVERLONG.reduce((value, [pattern, plain]) => value.replace(pattern, plain), text);
  return widened.replace(
    ENCODED,
    (_whole, wide?: string, percent?: string, logged?: string, escaped?: string) =>
      String.fromCharCode(
        Number.parseInt(wide ?? percent ?? logged ?? escaped ?? '', 16),
      ).toLowerCase(),
  );
}

/**
 * The form the server could end up reading: lower-case, decoded up to a fixed depth, NUL bytes gone,
 * backslashes as slashes and repeated slashes collapsed (the `//` of a `scheme://` is kept).
 */
export function normaliseRequestText(text: string, plusIsSpace = false): string {
  let current = text.slice(0, MAX_MATCHED_LENGTH).toLowerCase();
  if (plusIsSpace) current = current.replaceAll('+', ' ');
  for (let depth = 0; depth < MAX_DECODE_DEPTH; depth += 1) {
    const next = decodeOnce(current);
    if (next === current) break;
    current = next;
  }
  return current
    .replaceAll('\u0000', '')
    .replaceAll('\\', '/')
    .replace(/(?<!:)\/{2,}/g, '/');
}

/** What the signatures read: the text as typed (so encoded forms can be matched) and its normalised form. */
export function matchableText(text: string, plusIsSpace = false): string {
  const typed = text.slice(0, MAX_MATCHED_LENGTH).toLowerCase();
  return `${typed}${FORM_SEPARATOR}${normaliseRequestText(text, plusIsSpace)}`;
}
