/** How the Prisma double reads back `metadataTextIs(path, value)`. */
export function metadataIs(
  path: readonly string[],
  value: string,
): { raw: string; values: unknown[] } {
  return {
    raw: '? #> ?::text::text[] = to_jsonb(?::text)',
    values: ['<metadata>', `{${path.join(',')}}`, value],
  };
}
