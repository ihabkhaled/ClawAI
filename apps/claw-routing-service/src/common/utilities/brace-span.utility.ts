/**
 * The text from the first `{` to the last `}` after it, or null when there is no
 * such pair: exactly what `text.match(/\{[\s\S]*\}/)?.[0]` returned.
 *
 * The greedy regex is retried from every `{` when no `}` follows, so a model reply
 * made of many `{` and no `}` cost the square of its length (2.5 s at 100,000
 * characters, measured 2026-11-29). Two index searches give the same span in one
 * pass. The span is deliberately the widest one, as before: callers JSON.parse it
 * and treat a parse failure as "no object".
 */
export function outerBraceSpan(text: string): string | null {
  const first = text.indexOf('{');
  if (first === -1) {
    return null;
  }
  const last = text.lastIndexOf('}');
  return last > first ? text.slice(first, last + 1) : null;
}
