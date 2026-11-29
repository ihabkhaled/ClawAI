/**
 * Whether a UTF-16 code unit is one a JavaScript regular expression's `\s`
 * matches (WhiteSpace and LineTerminator, ECMA-262; the same set with or
 * without the `u` flag). The linear text scanners use it where a `\s*` used to
 * be re-scanned by the backtracking engine from every start position. An index
 * past the end (`charCodeAt` gives NaN) is never whitespace. The spec compares
 * it with `/\s/` for every code unit.
 */
export function isRegexWhitespace(code: number): boolean {
  if (code <= 0x20) {
    return code === 0x20 || (code >= 0x09 && code <= 0x0d);
  }
  if (code < 0xa0) {
    return false;
  }
  return (
    code === 0xa0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000 ||
    code === 0xfeff
  );
}

/** The first index at or after `from` that is not `\s` whitespace, or the text's length. */
export function whitespaceRunEnd(text: string, from: number): number {
  let index = from;
  while (index < text.length && isRegexWhitespace(text.charCodeAt(index))) {
    index += 1;
  }
  return index;
}
