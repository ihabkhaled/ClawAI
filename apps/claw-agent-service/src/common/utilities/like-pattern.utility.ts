/** A substring pattern for `ilike`: the user's own `%`, `_` and `\\` match themselves. */
export function containsPattern(text: string): string {
  return `%${text.replaceAll(/[\\%_]/g, '\\$&')}%`;
}
