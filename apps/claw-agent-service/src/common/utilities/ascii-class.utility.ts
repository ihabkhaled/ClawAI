/**
 * Character classes of a regular expression without the `u` flag, tested on a
 * UTF-16 code (`text.charCodeAt(index)`). An index past the end gives NaN,
 * which is in no class. Used by the linear shape check that replaced a
 * backtracking pattern (`jwt-shape.utility.ts`).
 */

/** `\d`: `0` to `9`. */
export function isAsciiDigitCode(code: number): boolean {
  return code >= 0x30 && code <= 0x39;
}

/** `\w`, the side of a `\b` that counts as a word: `A-Z`, `a-z`, `0-9` and `_`. */
export function isAsciiWordCode(code: number): boolean {
  return (
    isAsciiDigitCode(code) ||
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    code === 0x5f
  );
}
