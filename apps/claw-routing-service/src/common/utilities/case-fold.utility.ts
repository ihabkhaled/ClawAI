import {
  ASCII_CODE_POINT_LIMIT,
  SAME_CODE_POINT_IGNORING_CASE,
} from '../constants/case-fold.constants';

/** Two single code points that a `iu` pattern treats as the same character. */
export function isSameCodePointIgnoringCase(left: string, right: string): boolean {
  if (left === right) {
    return true;
  }
  const leftCode = left.codePointAt(0) ?? 0;
  const rightCode = right.codePointAt(0) ?? 0;
  // Simple case folding maps ASCII onto ASCII by lower-casing letters only.
  return leftCode < ASCII_CODE_POINT_LIMIT && rightCode < ASCII_CODE_POINT_LIMIT
    ? left.toLowerCase() === right.toLowerCase()
    : SAME_CODE_POINT_IGNORING_CASE.test(`${left}${right}`);
}

/**
 * Where `word` ends when `text` holds it at `index`, compared as a `iu` regular
 * expression compares a literal (code point by code point, simple case folding),
 * or -1 when it is not there. Linear in the length of `word`.
 */
export function caseFoldedWordEnd(text: string, index: number, word: string): number {
  let position = index;
  for (const expected of word) {
    const code = text.codePointAt(position);
    if (code === undefined) {
      return -1;
    }
    const actual = String.fromCodePoint(code);
    if (!isSameCodePointIgnoringCase(expected, actual)) {
      return -1;
    }
    position += actual.length;
  }
  return position;
}
