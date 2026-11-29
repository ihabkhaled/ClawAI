/** True for `[A-Za-z0-9_]`, the characters a regex `\b` (no `u` or `i` flag) counts as a word. */
export function isAsciiWordCode(code: number): boolean {
  return (
    (code >= 0x30 && code <= 0x39) ||
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    code === 0x5f
  );
}

/** True for `[A-Za-z0-9_-]`, the base64url alphabet a JWT segment is written in. */
export function isBase64UrlCode(code: number): boolean {
  return isAsciiWordCode(code) || code === 0x2d;
}

/** A regex `\b` at `index`: a word character on exactly one side (the ends of the text count as non-word). */
export function isAsciiWordBoundary(text: string, index: number): boolean {
  const before = index > 0 && isAsciiWordCode(text.charCodeAt(index - 1));
  const after = index < text.length && isAsciiWordCode(text.charCodeAt(index));
  return before !== after;
}
