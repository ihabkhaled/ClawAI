import type { TextSpan } from '../types/text-span.types';

/**
 * `text` with each span replaced by what `replace` returns for it, the way `replaceAll` with a
 * global regex and a replacer function does: spans are left to right and never overlap, the
 * replacement is inserted as is, and text outside the spans is untouched.
 */
export function replaceSpans(
  text: string,
  spans: readonly TextSpan[],
  replace: (match: string) => string,
): string {
  if (spans.length === 0) {
    return text;
  }
  const parts: string[] = [];
  let cursor = 0;
  for (const { start, end } of spans) {
    parts.push(text.slice(cursor, start), replace(text.slice(start, end)));
    cursor = end;
  }
  parts.push(text.slice(cursor));
  return parts.join('');
}
