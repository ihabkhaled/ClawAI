/**
 * Escapes LIKE metacharacters (backslash first) so user text matches literally: `ilike` takes a
 * pattern, not plain text.
 */
export function escapeLikePattern(text: string): string {
  return text.replaceAll(/[\\%_]/g, (char) => `\\${char}`);
}

/** An `ilike` pattern that finds `value` anywhere, as plain text. */
export function containsPattern(value: string): string {
  return `%${escapeLikePattern(value)}%`;
}
