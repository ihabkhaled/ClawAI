/** One `<item>` of an RSS 2.0 feed, as plain strings (markup still inside `contentHtml`). */
export type BlogFeedItem = {
  title?: string;
  link?: string;
  guid?: string;
  publishedAt?: string;
  author?: string;
  /** `content:encoded`, else `description`; HTML, entity-decoded once. */
  contentHtml?: string;
};

export type BlogFeed = {
  title?: string;
  description?: string;
  author?: string;
  items: BlogFeedItem[];
};

/** Most items read from one feed; a feed is a list of recent posts, never an archive. */
export const BLOG_FEED_MAX_ITEMS = 100;
/** Longest XML read, in characters (the fetch layer caps the body at 1 MiB too). */
export const BLOG_FEED_MAX_CHARS = 1_048_576;

const XML_ENTITY = /&(#x[0-9a-f]{1,6}|#\d{1,7}|lt|gt|quot|apos|amp);/giu;
const NAMED: ReadonlyMap<string, string> = new Map([
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['amp', '&'],
]);
const CDATA_OPEN = '<![CDATA[';
const CDATA_CLOSE = ']]>';

/** XML entities decoded in one pass (so `&amp;lt;` becomes `&lt;`, never `<`). */
export function decodeXmlEntities(value: string): string {
  return value.replaceAll(XML_ENTITY, (match, body: string) => {
    const named = NAMED.get(body.toLowerCase());
    if (named !== undefined) {
      return named;
    }
    const code = body.toLowerCase().startsWith('#x')
      ? Number.parseInt(body.slice(2), 16)
      : Number.parseInt(body.slice(1), 10);
    return code > 0 && code <= 0x10_ffff && !(code >= 0xd8_00 && code <= 0xdf_ff)
      ? String.fromCodePoint(code)
      : match;
  });
}

/** The text of an XML value: a CDATA section as is, anything else entity-decoded. */
export function xmlValue(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.startsWith(CDATA_OPEN) && trimmed.endsWith(CDATA_CLOSE)
    ? trimmed.slice(CDATA_OPEN.length, -CDATA_CLOSE.length).trim()
    : decodeXmlEntities(trimmed);
}

function isTagBoundary(char: string | undefined): boolean {
  return (
    char === '>' || char === '/' || char === ' ' || char === '\n' || char === '\t' || char === '\r'
  );
}

/** Index of `<name` as a whole tag name at or after `from`, or -1. Linear: no backtracking regex. */
function findOpen(xml: string, name: string, from: number): number {
  let at = xml.indexOf(`<${name}`, from);
  while (at !== -1 && !isTagBoundary(xml[at + name.length + 1])) {
    at = xml.indexOf(`<${name}`, at + 1);
  }
  return at;
}

/** Raw inner text of the first `<name>` in `block`, or undefined (self-closing and missing give undefined). */
export function tagInner(block: string, name: string): string | undefined {
  const open = findOpen(block, name, 0);
  if (open === -1) {
    return undefined;
  }
  const openEnd = block.indexOf('>', open);
  if (openEnd === -1 || block[openEnd - 1] === '/') {
    return undefined;
  }
  const close = block.indexOf(`</${name}>`, openEnd);
  return close === -1 ? undefined : block.slice(openEnd + 1, close);
}

function tagValue(block: string, name: string): string | undefined {
  const raw = tagInner(block, name);
  if (raw === undefined) {
    return undefined;
  }
  const value = xmlValue(raw);
  return value.length > 0 ? value : undefined;
}

function itemBlocks(xml: string): { head: string; blocks: string[] } {
  const blocks: string[] = [];
  const first = findOpen(xml, 'item', 0);
  let at = first;
  while (at !== -1 && blocks.length < BLOG_FEED_MAX_ITEMS) {
    const end = xml.indexOf('</item>', at);
    if (end === -1) {
      break;
    }
    blocks.push(xml.slice(at, end));
    at = findOpen(xml, 'item', end);
  }
  return { head: first === -1 ? xml : xml.slice(0, first), blocks };
}

/** An RSS 2.0 feed (Medium, Tumblr, podcast hosts). Atom is not read here. null when it is not RSS. */
export function parseRssFeed(xml: string): BlogFeed | null {
  const capped = xml.slice(0, BLOG_FEED_MAX_CHARS);
  if (findOpen(capped, 'rss', 0) === -1) {
    return null;
  }
  const { head, blocks } = itemBlocks(capped);
  const items = blocks.map((block): BlogFeedItem => ({
    title: tagValue(block, 'title'),
    link: tagValue(block, 'link'),
    guid: tagValue(block, 'guid'),
    publishedAt: tagValue(block, 'pubDate'),
    author: tagValue(block, 'dc:creator') ?? tagValue(block, 'author'),
    contentHtml: tagValue(block, 'content:encoded') ?? tagValue(block, 'description'),
  }));
  return {
    title: tagValue(head.slice(head.indexOf('<channel')), 'title'),
    description: tagValue(head, 'description'),
    author: tagValue(head, 'itunes:author'),
    items,
  };
}

const IMG_SRC = /<img\b[^>]{0,2000}?\bsrc="([^"]{1,2000})"/iu;

/** The first `<img src>` of an HTML fragment (bounded scan), for a thumbnail. */
export function firstImageSrc(html: string): string | undefined {
  return IMG_SRC.exec(html.slice(0, 100_000))?.[1];
}
