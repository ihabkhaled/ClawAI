// Tags and elements of untrusted HTML or XML, found by forward scans only.
//
// A fetched page, feed or sitemap is attacker input. `<[^>]+>` and
// `<tag[^>]*>([\s\S]*?)</tag>` look harmless, but when the closing character never comes, every
// opener rescans to the end: one page of "<" or "<meta " held the service's only thread for minutes
// (2026-11-29). Every scan here only moves forward, so the cost grows in a straight line.
//
// An `opener` is a global pattern naming the tag in its first group, e.g. `/<(script|style)\b/gi`.
// A `closer` is a global pattern for where the end tag STARTS: the name and one character that ends
// a tag name, e.g. `/<\/script(?=[\t\n\f\r />])/gi`. The end tag then runs to the next `>`, found
// with indexOf, so `</script >` and `</script x>` close the element as in a browser or an XML
// parser. Never let one pattern read the whole end tag (`<\/script\b[^>]*>`): when the `>` never
// comes, every candidate rescans to the end.

import type { HtmlBlock, HtmlOpenTag, HtmlSpan } from '../types/html-scan.types';

/** The same result as replacing `/<\/?[^>]+>/g`. */
export function stripTags(html: string, replacement: string): string {
  const parts: string[] = [];
  let kept = 0;
  let from = 0;
  for (;;) {
    const open = html.indexOf('<', from);
    const close = open === -1 ? -1 : html.indexOf('>', open + 1);
    if (close === -1) {
      parts.push(html.slice(kept));
      return parts.join('');
    }
    if (close === open + 1) {
      from = close;
      continue;
    }
    parts.push(html.slice(kept, open), replacement);
    kept = close + 1;
    from = kept;
  }
}

/** Every opening tag, as replacing or matching `<name\b[^>]*>` would find them. */
export function openTags(html: string, opener: RegExp): HtmlOpenTag[] {
  const found: HtmlOpenTag[] = [];
  let consumed = 0;
  for (const match of html.matchAll(opener)) {
    if (match.index < consumed) {
      continue;
    }
    const close = html.indexOf('>', match.index);
    if (close === -1) {
      return found;
    }
    consumed = close + 1;
    found.push({
      name: (match[1] ?? '').toLowerCase(),
      start: match.index,
      end: consumed,
      tag: html.slice(match.index, consumed),
    });
  }
  return found;
}

/**
 * Every `<name ...>inner</name ...>`, as a global lazy-body pattern would find them. A name whose
 * closing tag never comes is searched for once, never again.
 */
export function elementBlocks(
  html: string,
  opener: RegExp,
  closers: ReadonlyMap<string, RegExp>,
  limit = Number.POSITIVE_INFINITY,
): HtmlBlock[] {
  const found: HtmlBlock[] = [];
  const unclosed = new Set<string>();
  let removedUntil = 0;
  let tagEnd = -1;
  for (const match of html.matchAll(opener)) {
    if (found.length >= limit) {
      return found;
    }
    const name = (match[1] ?? '').toLowerCase();
    if (match.index < removedUntil || unclosed.has(name)) {
      continue;
    }
    if (tagEnd < match.index) {
      tagEnd = html.indexOf('>', match.index);
    }
    if (tagEnd === -1) {
      return found;
    }
    const close = findFrom(html, closers.get(name), tagEnd + 1);
    if (close === null) {
      unclosed.add(name);
      continue;
    }
    removedUntil = close.end;
    found.push({
      name,
      start: match.index,
      end: close.end,
      openTag: html.slice(match.index, tagEnd + 1),
      inner: html.slice(tagEnd + 1, close.start),
    });
  }
  return found;
}

/** `html` with every such element replaced. */
export function removeBlocks(
  html: string,
  opener: RegExp,
  closers: ReadonlyMap<string, RegExp>,
  replacement: string,
): string {
  const parts: string[] = [];
  let kept = 0;
  for (const block of elementBlocks(html, opener, closers)) {
    parts.push(html.slice(kept, block.start), replacement);
    kept = block.end;
  }
  parts.push(html.slice(kept));
  return parts.join('');
}

/** The first end tag at or after `from`, up to its `>`. Null when none starts or none ends. */
function findFrom(html: string, closer: RegExp | undefined, from: number): HtmlSpan | null {
  if (closer === undefined) {
    return null;
  }
  closer.lastIndex = from;
  const match = closer.exec(html);
  closer.lastIndex = 0;
  if (match === null) {
    return null;
  }
  // No `>` after this end tag means none after any later one either: the element is unclosed.
  const tagEnd = html.indexOf('>', match.index + match[0].length);
  return tagEnd === -1 ? null : { start: match.index, end: tagEnd + 1 };
}
