/**
 * Whether a UTF-16 code unit ends a line for a regular expression: `^` and `$`
 * under the `m` flag, and what `.` refuses (`\n`, `\r`, U+2028, U+2029). The
 * spec compares it with `/./` for every code unit.
 */
export function isLineTerminator(code: number): boolean {
  return code === 0x0a || code === 0x0d || code === 0x2028 || code === 0x2029;
}

/** The index of the first line terminator at or after `from`, or the text's length. */
export function lineEnd(text: string, from: number): number {
  let index = from;
  while (index < text.length && !isLineTerminator(text.charCodeAt(index))) {
    index += 1;
  }
  return index;
}
