/** Makes a text match itself inside a `LIKE` pattern: `%`, `_` and the escape character stay literal. */
export function escapeLikePattern(value: string): string {
  return value.replaceAll(/[\\%_]/g, String.raw`\$&`);
}
