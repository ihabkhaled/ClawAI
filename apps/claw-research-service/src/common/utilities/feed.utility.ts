import {
  HTML_ATTR_RE,
  HTML_ENTITY_MAP,
  HTML_ENTITY_RE,
  HTML_MAX_URL_CHARS,
} from '../constants/html-extract.constants';
import {
  FEED_ATOM_ENTRY_OPENER_RE,
  FEED_ATOM_LINK_OPENER_RE,
  FEED_ATOM_ROOT_OPENER_RE,
  FEED_ATOM_XMLNS_RE,
  FEED_CDATA_RE,
  FEED_CLOSERS,
  FEED_PUBDATE_OPENER_RE,
  FEED_PUBLISHED_OPENER_RE,
  FEED_RSS_ITEM_OPENER_RE,
  FEED_RSS_LINK_OPENER_RE,
  FEED_RSS_ROOT_RE,
  FEED_TITLE_OPENER_RE,
  FEED_UPDATED_OPENER_RE,
} from '../constants/feed.constants';
import { elementBlocks, openTags } from './html-scan.utility';
import type { FeedEntry, FeedParseResult } from '../types/feed.types';

/**
 * RSS 2.0 / Atom feed parser, no XML library — same hand-rolled tag-matching
 * as `sitemap.utility.ts` and the pre-existing Bing-RSS search fallback.
 * Only what a crawl needs to turn feed entries into candidate URLs: title,
 * link, published/updated date. Everything else in the feed (categories,
 * enclosures, author) is left unread.
 */
export function parseFeedXml(xml: string): FeedParseResult {
  if (FEED_RSS_ROOT_RE.test(xml)) {
    return { kind: 'rss', entries: parseRssItems(xml) };
  }
  if (openTags(xml, FEED_ATOM_ROOT_OPENER_RE).some(({ tag }) => FEED_ATOM_XMLNS_RE.test(tag))) {
    return { kind: 'atom', entries: parseAtomEntries(xml) };
  }
  return { kind: 'unrecognized' };
}

function parseRssItems(xml: string): FeedEntry[] {
  const entries: FeedEntry[] = [];
  for (const { inner } of elementBlocks(xml, FEED_RSS_ITEM_OPENER_RE, FEED_CLOSERS)) {
    const url = readTagText(inner, FEED_RSS_LINK_OPENER_RE);
    if (url === null || url.length === 0 || url.length > HTML_MAX_URL_CHARS) {
      continue;
    }
    entries.push({
      title: readTagText(inner, FEED_TITLE_OPENER_RE),
      url,
      publishedAt: readTagText(inner, FEED_PUBDATE_OPENER_RE),
    });
  }
  return entries;
}

function parseAtomEntries(xml: string): FeedEntry[] {
  const entries: FeedEntry[] = [];
  for (const { inner } of elementBlocks(xml, FEED_ATOM_ENTRY_OPENER_RE, FEED_CLOSERS)) {
    const url = readAtomLink(inner);
    if (url === null || url.length > HTML_MAX_URL_CHARS) {
      continue;
    }
    entries.push({
      title: readTagText(inner, FEED_TITLE_OPENER_RE),
      url,
      publishedAt:
        readTagText(inner, FEED_UPDATED_OPENER_RE) ?? readTagText(inner, FEED_PUBLISHED_OPENER_RE),
    });
  }
  return entries;
}

/**
 * Atom links are self-closing tags with an `href` attribute, and an entry
 * can carry several (`rel="self"`, `rel="edit"`, …). The one that matters
 * here has no `rel` at all (defaults to "alternate" per the Atom spec) or an
 * explicit `rel="alternate"`.
 */
function readAtomLink(entryBlock: string): string | null {
  for (const { tag } of openTags(entryBlock, FEED_ATOM_LINK_OPENER_RE)) {
    const rel = tag.match(HTML_ATTR_RE.rel)?.[1]?.toLowerCase();
    if (rel !== undefined && rel !== 'alternate') {
      continue;
    }
    const href = tag.match(HTML_ATTR_RE.href)?.[1];
    if (href !== undefined) {
      return decodeFeedText(href);
    }
  }
  return null;
}

function readTagText(container: string, opener: RegExp): string | null {
  const raw = elementBlocks(container, opener, FEED_CLOSERS, 1).at(0)?.inner;
  if (raw === undefined) {
    return null;
  }
  const trimmed = raw.trim();
  const cdataMatch = trimmed.match(FEED_CDATA_RE);
  const unwrapped = cdataMatch?.[1] ?? trimmed;
  const text = decodeFeedText(unwrapped.trim());
  return text.length > 0 ? text : null;
}

function decodeFeedText(value: string): string {
  return value.replaceAll(
    HTML_ENTITY_RE,
    (match, entity: string) => HTML_ENTITY_MAP.get(entity) ?? match,
  );
}
