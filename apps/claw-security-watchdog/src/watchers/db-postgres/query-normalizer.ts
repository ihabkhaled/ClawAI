/**
 * Turns the text of a running statement into its SHAPE: string literals become `'?'` and numbers
 * become `$n`, so no row value read from `pg_stat_activity` ever leaves this function. A numeric
 * tautology such as `1=1` is kept as it is (it holds no row data and it is what the injection
 * patterns look for).
 */
const MAX_NORMALIZED_LENGTH = 500;
const TAUTOLOGY_MARK = '\u0001';

export function normalizeQueryText(query: string): string {
  // A quoted string, `''` being an escaped quote; linear time on a bounded statement.
  const withoutStrings = query.replace(/'(?:[^']|'')*'/g, "'?'");
  const marked = withoutStrings.replace(
    /\b(\d+)\s*=\s*\1\b/g,
    `${TAUTOLOGY_MARK}$1${TAUTOLOGY_MARK}`,
  );
  let counter = 0;
  // eslint-disable-next-line security/detect-unsafe-regex -- one optional fraction, bounded input
  const withoutNumbers = marked.replace(/\b\d+(?:\.\d+)?\b/g, () => {
    counter += 1;
    return `$${counter}`;
  });
  const restored = withoutNumbers.replace(
    new RegExp(`${TAUTOLOGY_MARK}(\\$\\d+|\\d+)${TAUTOLOGY_MARK}`, 'g'),
    '1=1',
  );
  const collapsed = restored.replace(/\s+/g, ' ').trim();
  return collapsed.length > MAX_NORMALIZED_LENGTH
    ? `${collapsed.slice(0, MAX_NORMALIZED_LENGTH)}...`
    : collapsed;
}
