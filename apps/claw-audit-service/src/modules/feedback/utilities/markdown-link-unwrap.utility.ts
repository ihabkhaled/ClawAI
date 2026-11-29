/**
 * Replaces every `<opener>text](target)` with its `text`: the same result as
 * `value.replaceAll(/\[([^\]]*)\]\([^)]*\)/g, '$1')` for the opener `[`, and as
 * the `!\[` form for the opener `![`.
 *
 * Feedback is anonymous input. The patterns rescanned to the first `]` (and
 * then to the first `)`) from every opener, so a body of `[` cost the square of
 * its length. The first `]` after an opener, and the first `)` after a `](`, is
 * the same for every opener before it, so each is searched for once.
 */
export function unwrapMarkdownLinks(value: string, opener: string): string {
  let output = '';
  let copied = 0;
  let close = -1;
  let targetEnd = -1;
  let start = value.indexOf(opener);
  while (start !== -1) {
    const textStart = start + opener.length;
    if (close < textStart) close = value.indexOf(']', textStart);
    if (close === -1) break;
    if (value.charAt(close + 1) !== '(') {
      start = value.indexOf(opener, start + 1);
      continue;
    }
    if (targetEnd < close + 2) targetEnd = value.indexOf(')', close + 2);
    if (targetEnd === -1) break;
    output += value.slice(copied, start) + value.slice(textStart, close);
    copied = targetEnd + 1;
    start = value.indexOf(opener, copied);
  }
  return output + value.slice(copied);
}
