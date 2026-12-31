/**
 * Escapes LIKE metacharacters (backslash first) so user text matches literally: Prisma sends `contains` as a
 * LIKE pattern without escaping it.
 */
export function escapeLikePattern(text: string): string {
  return text.replaceAll(/[\\%_]/g, (char) => `\\${char}`);
}
