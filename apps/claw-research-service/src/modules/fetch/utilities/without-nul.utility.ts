const NUL = '\u0000';

/**
 * PostgreSQL text cannot hold a NUL character (0x00); a write that carries one fails with a database error. A fetched PDF
 * or page can put one in its extracted text, so text is cleaned before it is stored. Linear: no pattern, and the same
 * string comes back when there is nothing to remove. A missing title (null) stays null.
 */
export function withoutNul(text: string): string;
export function withoutNul(text: string | null): string | null;
export function withoutNul(text: string | null): string | null {
  if (text === null) {
    return null;
  }
  return text.includes(NUL) ? text.split(NUL).join('') : text;
}
