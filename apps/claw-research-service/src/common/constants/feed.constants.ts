// Openers and closers for `html-scan.utility.ts`; a feed is attacker input (2026-11-29).
export const FEED_RSS_ROOT_RE = /<rss\b/i;
export const FEED_ATOM_ROOT_OPENER_RE = /<(feed)\b/gi;
export const FEED_ATOM_XMLNS_RE = /xmlns\s*=\s*["']http:\/\/www\.w3\.org\/2005\/Atom["']/i;

export const FEED_RSS_ITEM_OPENER_RE = /<(item)\b/gi;
export const FEED_ATOM_ENTRY_OPENER_RE = /<(entry)\b/gi;
export const FEED_TITLE_OPENER_RE = /<(title)\b/gi;
/** RSS: `<link>text</link>`. */
export const FEED_RSS_LINK_OPENER_RE = /<(link)\b/gi;
/** Atom: `<link href="..."/>`, optionally with a `rel` that isn't "alternate". */
export const FEED_ATOM_LINK_OPENER_RE = /<(link)\b/gi;
export const FEED_PUBDATE_OPENER_RE = /<(pubDate)\b/gi;
export const FEED_UPDATED_OPENER_RE = /<(updated)\b/gi;
export const FEED_PUBLISHED_OPENER_RE = /<(published)\b/gi;

export const FEED_CLOSERS: ReadonlyMap<string, RegExp> = new Map([
  ['item', /<\/item>/gi],
  ['entry', /<\/entry>/gi],
  ['title', /<\/title>/gi],
  ['link', /<\/link>/gi],
  ['pubdate', /<\/pubDate>/gi],
  ['updated', /<\/updated>/gi],
  ['published', /<\/published>/gi],
]);

export const FEED_CDATA_RE = /^<!\[CDATA\[([\s\S]*?)\]\]>$/i;
