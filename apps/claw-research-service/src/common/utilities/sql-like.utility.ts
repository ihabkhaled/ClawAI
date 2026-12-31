/** `text` as a literal inside a LIKE pattern: `%`, `_` and `\\` match themselves, as Prisma 7 did for `contains`. */
export function escapeLike(text: string): string {
  return text.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}
