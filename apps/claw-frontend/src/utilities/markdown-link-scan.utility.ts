import type { MarkdownLinkShape } from '@/types/markdown-scan.types';
import { isWhitespaceChar } from '@/utilities/text-scan.utility';

/**
 * Replaces every markdown link (or image) of `shape` in `text` with what `render` returns for its
 * label and address, left to right, the way `text.replaceAll(/\[([^\]]+)\]\(([^)]+)\)/gu, …)` and
 * its variants did.
 *
 * The regex looked for the next `]` (and the next `)`) again from every `[`, so a long run of
 * brackets with no link took 14 to 20 s on 200,000 characters (2026-11-29). Here each search starts
 * where the previous one stopped, unless the previous answer is still ahead, so the text is read a
 * small fixed number of times whatever it contains.
 */
export function replaceMarkdownLinks(
  text: string,
  shape: MarkdownLinkShape,
  render: (label: string, url: string) => string,
): string {
  const opener = shape.image ? '![' : '[';
  let output = '';
  let copiedUpTo = 0;
  let searchFrom = 0;
  // The first `]` at or after `closeFrom` is `closeAt` (-1: there is none).
  let closeFrom = Number.POSITIVE_INFINITY;
  let closeAt = -1;
  // The first `)` (or space, for `urlStopsAtSpace`) at or after `stopFrom` is `stopAt`.
  let stopFrom = Number.POSITIVE_INFINITY;
  let stopAt = -1;
  const isUrlStop = (char: string): boolean =>
    char === ')' || (shape.urlStopsAtSpace && isWhitespaceChar(char));

  for (;;) {
    const start = text.indexOf(opener, searchFrom);
    if (start === -1) {
      break;
    }
    const labelStart = start + opener.length;
    if (labelStart < closeFrom || (closeAt !== -1 && closeAt < labelStart)) {
      closeFrom = labelStart;
      closeAt = text.indexOf(']', labelStart);
    }
    if (closeAt === -1) {
      // No `]` from here on, so no later opener can start a link either.
      break;
    }
    const urlStart = closeAt + 2;
    const hasLabel = closeAt - labelStart >= shape.labelMin && text.charAt(closeAt + 1) === '(';
    if (hasLabel && (urlStart < stopFrom || (stopAt !== -1 && stopAt < urlStart))) {
      stopFrom = urlStart;
      stopAt = -1;
      for (let index = urlStart; index < text.length; index += 1) {
        if (isUrlStop(text.charAt(index))) {
          stopAt = index;
          break;
        }
      }
    }
    const isLink =
      hasLabel && stopAt !== -1 && text.charAt(stopAt) === ')' && stopAt - urlStart >= shape.urlMin;
    if (!isLink) {
      searchFrom = start + 1;
      continue;
    }
    output +=
      text.slice(copiedUpTo, start) +
      render(text.slice(labelStart, closeAt), text.slice(urlStart, stopAt));
    copiedUpTo = stopAt + 1;
    searchFrom = stopAt + 1;
  }
  return output + text.slice(copiedUpTo);
}
