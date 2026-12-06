/**
 * Turns the text of a running statement into its SHAPE: string literals become `'?'` and numbers
 * become `$n`, so no row value read from `pg_stat_activity` ever leaves this function. A numeric
 * tautology such as `1=1` is kept as it is (it holds no row data and it is what the injection
 * patterns look for).
 */
const MAX_NORMALIZED_LENGTH = 500;
const TAUTOLOGY_MARK = '\u0001';

// eslint-disable-next-line security/detect-unsafe-regex -- anchored, one optional identifier, input capped to 70 chars
const DOLLAR_TAG = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/;
const IDENTIFIER_CHAR = /[A-Za-z0-9_$]/;

/** End index (exclusive) of the quoted string starting at `start`, or -1 when it is never closed. */
function endOfQuoted(query: string, start: number, backslashEscapes: boolean): number {
  for (let index = start + 1; index < query.length; index += 1) {
    const char = query.charAt(index);
    if (backslashEscapes && char === '\\') {
      index += 1;
    } else if (char === "'") {
      if (query.charAt(index + 1) !== "'") return index + 1;
      index += 1;
    }
  }
  return -1;
}

/**
 * Replaces every string literal with `'?'`: plain, `E'...'` (backslash escapes) and dollar-quoted
 * (`$tag$..$tag$`). A literal that is never closed is redacted to the end of the text, so a truncated
 * statement cannot leak what follows its opening quote.
 */
function redactStrings(query: string): string {
  let output = '';
  let index = 0;
  while (index < query.length) {
    const char = query.charAt(index);
    const previous = query.charAt(index - 1);
    if (char === "'") {
      // E'..' only when the E is a token of its own: LIKE'..', date'..' and ELSE'..' are plain strings.
      const isEscapeString =
        (previous === 'E' || previous === 'e') && !IDENTIFIER_CHAR.test(query.charAt(index - 2));
      const end = endOfQuoted(query, index, isEscapeString);
      output += "'?'";
      if (end === -1) return output;
      index = end;
    } else if (char === '$' && !IDENTIFIER_CHAR.test(previous)) {
      const tag = DOLLAR_TAG.exec(query.slice(index, index + 70));
      if (tag === null) {
        output += char;
        index += 1;
      } else {
        const closing = query.indexOf(tag[0], index + tag[0].length);
        output += "'?'";
        if (closing === -1) return output;
        index = closing + tag[0].length;
      }
    } else {
      output += char;
      index += 1;
    }
  }
  return output;
}

export function normalizeQueryText(query: string): string {
  const withoutStrings = redactStrings(query);
  const marked = withoutStrings.replace(
    /\b(\d+)\s*=\s*\1\b/g,
    `${TAUTOLOGY_MARK}$1${TAUTOLOGY_MARK}`,
  );
  let counter = 0;
  // eslint-disable-next-line security/detect-unsafe-regex -- one optional fraction, bounded input
  const withoutNumbers = marked.replace(/(?<!\$)\b\d+(?:\.\d+)?\b/g, () => {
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
