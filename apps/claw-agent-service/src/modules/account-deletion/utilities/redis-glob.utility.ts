/** Escapes the characters Redis MATCH treats as glob syntax, so an id can only match itself. */
export function escapeRedisGlob(value: string): string {
  return value.replaceAll(/[\\*?[\]]/g, (character) => `\\${character}`);
}
