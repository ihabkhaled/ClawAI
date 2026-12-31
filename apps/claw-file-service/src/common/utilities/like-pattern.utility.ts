/** An `ilike` pattern that finds `value` as plain text: `%`, `_` and `\` in it match themselves. */
export function containsPattern(value: string): string {
  return `%${value.replaceAll(/[\\%_]/g, '\\$&')}%`;
}
