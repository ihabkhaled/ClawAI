/**
 * The text from the first `[` to the last `]` after it, or null: what `/\[[\s\S]*\]/` matched,
 * found with two index lookups. The regex rescanned to the end of a model reply from every `[`
 * when no `]` followed, which is quadratic on a long reply (2026-11-29 ReDoS triage).
 */
export function outerJsonArrayText(text: string): string | null {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  return start < 0 || end < start ? null : text.slice(start, end + 1);
}
