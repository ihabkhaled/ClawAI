import { isLineTerminator } from './line-terminator.utility';

/**
 * `url` without its `#fragment`: from the first `#` after the last line break
 * to the end, exactly what `url.replace(/#.*$/u, '')` removed (`.` stops at a
 * line break and `$` is the end of the text, so a `#` on an earlier line was
 * never the match). The regex re-scanned to the next line break from every
 * `#`, which took ~19 s on 200,000 characters; this walks the text once.
 */
export function stripUrlFragment(url: string): string {
  let lastLineStart = url.length;
  while (lastLineStart > 0 && !isLineTerminator(url.charCodeAt(lastLineStart - 1))) {
    lastLineStart -= 1;
  }
  const hash = url.indexOf('#', lastLineStart);
  return hash === -1 ? url : url.slice(0, hash);
}
