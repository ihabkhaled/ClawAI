import { isRegexWhitespace } from './regex-whitespace.utility';

/**
 * The body of the first code fence in a model reply, or null when that fence
 * never closes. The opener's optional `json` tag and the whitespace after it
 * are skipped, and the body runs to the next three backticks: exactly the
 * capture of `/```(?:json)?\s*([\s\S]*?)```/u`. The regex tried every split of
 * the whitespace after an unclosed opener between `\s*` and the lazy body,
 * which was quadratic (~3.5 s for 200,000 tabs); this is one forward pass.
 *
 * When the first fence does not close, no later one can match either (every
 * later opener starts after the point the first one already searched from),
 * so the answer is decided by the first opener alone, as it was by the regex.
 */
export function firstFencedBlock(text: string): string | null {
  const open = text.indexOf('```');
  if (open === -1) {
    return null;
  }
  let start = open + 3;
  if (text.startsWith('json', start)) {
    start += 4;
  }
  while (start < text.length && isRegexWhitespace(text.charCodeAt(start))) {
    start += 1;
  }
  const close = text.indexOf('```', start);
  return close === -1 ? null : text.slice(start, close);
}
