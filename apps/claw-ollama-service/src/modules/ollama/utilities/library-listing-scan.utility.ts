import {
  LIBRARY_ANCHOR_MIN_ATTRIBUTE_GAP,
  LIBRARY_ANCHOR_OPEN,
  LIBRARY_HREF_PREFIX,
  LIBRARY_SLUG_QUOTE,
  LIBRARY_SLUG_STOP_CHARACTERS,
  LIBRARY_SUMMARY_BLOCK,
  LIBRARY_SUMMARY_OPEN,
  LIBRARY_TAG_END,
  LIBRARY_TAG_START,
  LIBRARY_TITLE_BLOCK,
  LIBRARY_TITLE_OPEN,
} from '../constants/discovery.constants';
import type {
  LibraryBlockKind,
  LibraryCardRead,
  LibraryCardText,
  LibraryHtmlIndex,
  LibraryItemMatch,
  LibraryTextBlock,
} from '../types/discovery.types';
import { findOccurrences, firstAtOrAfter, lastAtOrBefore } from './occurrence-index.utility';

function buildLibraryHtmlIndex(html: string): LibraryHtmlIndex {
  return {
    anchors: findOccurrences(html, LIBRARY_ANCHOR_OPEN),
    hrefs: findOccurrences(html, LIBRARY_HREF_PREFIX),
    tagEnds: findOccurrences(html, LIBRARY_TAG_END),
    tagStarts: findOccurrences(html, LIBRARY_TAG_START),
    titleOpens: findOccurrences(html, LIBRARY_TITLE_OPEN),
    summaryOpens: findOccurrences(html, LIBRARY_SUMMARY_OPEN),
  };
}

/** Where the slug starting at `start` ends, when a quote closes it and it is not empty; else -1. */
function slugEnd(html: string, start: number): number {
  let end = start;
  while (end < html.length && !LIBRARY_SLUG_STOP_CHARACTERS.includes(html.charAt(end))) {
    end += 1;
  }
  return end > start && html.charAt(end) === LIBRARY_SLUG_QUOTE ? end : -1;
}

/**
 * A text block (`<h2 …>text</h2>`, `<p …>text</p>`) opening at `open`: the tag runs
 * to the first `>`, the text to the next `<`, and the closer must follow at once.
 */
function readTextBlock(
  html: string,
  index: LibraryHtmlIndex,
  open: number,
  kind: LibraryBlockKind,
): LibraryTextBlock | null {
  const tagEnd = firstAtOrAfter(index.tagEnds, open + kind.open.length);
  if (tagEnd === -1) {
    return null;
  }
  const textStart = tagEnd + 1;
  const textEnd = firstAtOrAfter(index.tagStarts, textStart);
  const fits =
    textEnd !== -1 &&
    textEnd - textStart >= kind.minTextLength &&
    html.startsWith(kind.close, textEnd);
  return fits ? { start: open, textStart, textEnd, end: textEnd + kind.close.length } : null;
}

/** The first block of `kind` at or after `from`, trying each opener in turn. */
function firstTextBlock(
  html: string,
  index: LibraryHtmlIndex,
  opens: readonly number[],
  from: number,
  kind: LibraryBlockKind,
): LibraryTextBlock | null {
  let open = firstAtOrAfter(opens, from);
  while (open !== -1) {
    const block = readTextBlock(html, index, open, kind);
    if (block !== null) {
      return block;
    }
    open = firstAtOrAfter(opens, open + 1);
  }
  return null;
}

/**
 * The first title block at or after `from` and the first summary block after it. When
 * the first title has no summary after it, no later title has either, so null means
 * no card whose tag ends at or after `from` can be completed.
 */
function readCardText(html: string, index: LibraryHtmlIndex, from: number): LibraryCardText | null {
  const title = firstTextBlock(html, index, index.titleOpens, from, LIBRARY_TITLE_BLOCK);
  const summary =
    title === null
      ? null
      : firstTextBlock(html, index, index.summaryOpens, title.end, LIBRARY_SUMMARY_BLOCK);
  return title === null || summary === null ? null : { title, summary };
}

/**
 * The anchor at `anchor` read as a card: an `href="/library/<slug>"` in its tag (the
 * last one, as the greedy pattern took it), the tag's end, then the title and summary
 * after it. A card whose text is missing leaves every later card without it too, so
 * the scan ends there; an anchor that is simply not a card resumes after its tag.
 */
function readCard(html: string, index: LibraryHtmlIndex, anchor: number): LibraryCardRead {
  const tagEnd = firstAtOrAfter(index.tagEnds, anchor + LIBRARY_ANCHOR_OPEN.length);
  if (tagEnd === -1) {
    return { item: null, resumeAt: -1 };
  }
  let textFailedFrom = Number.POSITIVE_INFINITY;
  let href = lastAtOrBefore(index.hrefs, tagEnd);
  while (href !== -1 && href >= anchor + LIBRARY_ANCHOR_MIN_ATTRIBUTE_GAP) {
    const slugStart = href + LIBRARY_HREF_PREFIX.length;
    const end = slugEnd(html, slugStart);
    const closeEnd = end === -1 ? -1 : firstAtOrAfter(index.tagEnds, end + 1);
    // Text missing from a point on is missing from every later point too.
    if (closeEnd !== -1 && closeEnd + 1 < textFailedFrom) {
      const text = readCardText(html, index, closeEnd + 1);
      if (text !== null) {
        return {
          item: {
            slug: html.slice(slugStart, end).trim(),
            displayName: html.slice(text.title.textStart, text.title.textEnd).trim(),
            description: html.slice(text.summary.textStart, text.summary.textEnd).trim(),
          },
          resumeAt: text.summary.end,
        };
      }
      textFailedFrom = closeEnd + 1;
    }
    href = lastAtOrBefore(index.hrefs, href - 1);
  }
  const textFailed = textFailedFrom !== Number.POSITIVE_INFINITY;
  return { item: null, resumeAt: textFailed ? -1 : tagEnd + 1 };
}

/**
 * The search-result cards of an ollama.com page: an anchor whose `href` is
 * `/library/<slug>`, the first `<h2 …>name</h2>` after it and the first
 * `<p …>summary</p>` after that, trimmed. At most `limit` cards with a non-empty slug.
 *
 * The same cards the single global pattern
 * `<a[^>]+href="/library/([^":/]+)"[^>]*>[\s\S]*?<h2[^>]*>([^<]+)</h2>[\s\S]*?<p[^>]*>([^<]*)</p>`
 * found, whose lazy and greedy parts were retried from every `<a`: 431 ms on 64,000
 * characters of `<a ` (measured 2026-11-29), growing with the square of the page.
 * Each marker's positions are listed once and every question is a binary search, so
 * the page is read in one pass.
 */
export function scanLibraryItems(html: string, limit: number): LibraryItemMatch[] {
  const index = buildLibraryHtmlIndex(html);
  const items: LibraryItemMatch[] = [];
  let anchor = firstAtOrAfter(index.anchors, 0);
  while (anchor !== -1 && items.length < limit) {
    const read = readCard(html, index, anchor);
    if (read.item !== null && read.item.slug.length > 0) {
      items.push(read.item);
    }
    anchor = read.resumeAt === -1 ? -1 : firstAtOrAfter(index.anchors, read.resumeAt);
  }
  return items;
}
