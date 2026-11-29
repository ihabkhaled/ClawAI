/**
 * The text from the first `{` to the first `}` after it, or null: what `/\{[\s\S]*?\}/` matched,
 * found with two index lookups. The regex rescanned the rest of a model reply from every `{` when
 * no `}` followed, which is quadratic on a long reply (2026-11-29 ReDoS triage).
 */
export function firstJsonObjectText(text: string): string | null {
  const start = text.indexOf('{');
  const end = start < 0 ? -1 : text.indexOf('}', start + 1);
  return end < 0 ? null : text.slice(start, end + 1);
}
