/**
 * `[text](target)` and `![text](target)` become their text: the same result, leftmost first, as
 * `replaceAll(/!?\[([^\]]*)\]\([^)]*\)/gu, '$1')`, with each `]` and `)` looked up once. CodeQL
 * js/polynomial-redos: the regex re-scanned to the first `]` from every `[`, so a run of `[` cost the
 * square of its length (2026-11-29: 17.5 s for 200,000 of them in the board excerpt).
 */
export function dropLinkTargets(text: string): string {
  let output = '';
  let copied = 0;
  let close = -1;
  let paren = -1;
  let open = text.indexOf('[');
  while (open >= 0) {
    if (close < open) close = text.indexOf(']', open + 1);
    if (close < 0) break;
    if (text.charAt(close + 1) !== '(') {
      open = text.indexOf('[', open + 1);
      continue;
    }
    if (paren < close + 2) paren = text.indexOf(')', close + 2);
    if (paren < 0) break;
    const start = open - 1 >= copied && text.charAt(open - 1) === '!' ? open - 1 : open;
    output += text.slice(copied, start) + text.slice(open + 1, close);
    copied = paren + 1;
    open = text.indexOf('[', copied);
  }
  return output + text.slice(copied);
}
