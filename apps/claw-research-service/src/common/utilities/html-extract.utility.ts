/**
 * Extremely small HTML → text + metadata extractor. We intentionally avoid
 * browser-DOM dependencies. For full-fidelity extraction, the scrape layer
 * (phase 5) will add a dedicated adapter.
 */
import {
  FEED_LINK_MIME_TYPES,
  HTML_ANCHOR_HREF_RE,
  HTML_ANCHOR_OPENER_RE,
  HTML_ATTR_RE,
  HTML_BLOCKED_SCHEMES,
  HTML_ENTITY_MAP,
  HTML_ENTITY_RE,
  HTML_JSON_LD_TYPE_RE,
  HTML_LINK_OPENER_RE,
  HTML_MAX_URL_CHARS,
  HTML_META_OPENER_RE,
  HTML_REMOVED_BLOCK_CLOSERS,
  HTML_REMOVED_BLOCK_OPENER_RE,
  HTML_SCRIPT_CLOSERS,
  HTML_SCRIPT_OPENER_RE,
  HTML_TITLE_CLOSERS,
  HTML_TITLE_OPENER_RE,
  HTML_WHITESPACE_RE,
  OG_PREFIX,
  TWITTER_PREFIX,
} from '../constants/html-extract.constants';
import { decodeEntities } from './html-entities.utility';
import { elementBlocks, openTags, removeBlocks, stripTags } from './html-scan.utility';
import type { ExtractedHtml, HtmlMetadata } from '../types/html-extract.types';

export function extractHtml(html: string, baseUrl: string | null = null): ExtractedHtml {
  const titleBlock = elementBlocks(html, HTML_TITLE_OPENER_RE, HTML_TITLE_CLOSERS, 1).at(0);
  const title = titleBlock === undefined ? null : decodeEntities(titleBlock.inner.trim());

  const stripped = stripTags(
    removeBlocks(html, HTML_REMOVED_BLOCK_OPENER_RE, HTML_REMOVED_BLOCK_CLOSERS, ' '),
    ' ',
  );
  const decoded = stripped.replaceAll(
    HTML_ENTITY_RE,
    (match, entity: string) => HTML_ENTITY_MAP.get(entity) ?? match,
  );
  const text = decoded.replaceAll(HTML_WHITESPACE_RE, ' ').trim();

  const links = new Set<string>();
  for (const { tag } of openTags(html, HTML_ANCHOR_OPENER_RE)) {
    const href = HTML_ANCHOR_HREF_RE.exec(tag)?.[1];
    if (href === undefined || href.length > HTML_MAX_URL_CHARS) {
      continue;
    }
    const resolved = resolveLink(href, baseUrl);
    if (resolved !== null) {
      links.add(resolved);
    }
  }

  return { title, text, links: [...links], metadata: extractMetadata(html, baseUrl) };
}

function resolveLink(href: string, baseUrl: string | null): string | null {
  if (href.startsWith('#')) {
    return null;
  }
  const lower = href.toLowerCase();
  if (HTML_BLOCKED_SCHEMES.some((scheme) => lower.startsWith(scheme))) {
    return null;
  }
  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    return href;
  }
  if (baseUrl === null) {
    return null;
  }
  try {
    return new URL(href, baseUrl).href;
  } catch {
    return null;
  }
}

function attr(tag: string, pattern: RegExp): string | null {
  const match = tag.match(pattern);
  return match?.[1] ?? null;
}

/**
 * Head metadata, best-effort. Every `<meta>`/`<link>` tag is taken whole
 * first (`openTags`), then its attributes are read
 * out of that one tag's substring — attribute order in the source markup is
 * never assumed.
 */
function extractMetadata(html: string, baseUrl: string | null): HtmlMetadata {
  const metadata: HtmlMetadata = {
    description: null,
    robotsDirective: null,
    canonicalUrl: null,
    hreflangAlternates: [],
    openGraph: {},
    twitterCard: {},
    jsonLd: [],
    feedUrls: [],
  };

  for (const { tag } of openTags(html, HTML_META_OPENER_RE)) {
    const content = attr(tag, HTML_ATTR_RE.content);
    if (content === null) {
      continue;
    }
    const name = attr(tag, HTML_ATTR_RE.name)?.toLowerCase();
    const property = attr(tag, HTML_ATTR_RE.property)?.toLowerCase();

    if (name === 'description' && metadata.description === null) {
      metadata.description = content;
    } else if (name === 'robots' && metadata.robotsDirective === null) {
      metadata.robotsDirective = content;
    } else if (property?.startsWith(OG_PREFIX)) {
      metadata.openGraph[property.slice(OG_PREFIX.length)] = content;
    } else if (name?.startsWith(TWITTER_PREFIX)) {
      metadata.twitterCard[name.slice(TWITTER_PREFIX.length)] = content;
    }
  }

  for (const { tag } of openTags(html, HTML_LINK_OPENER_RE)) {
    const rel = attr(tag, HTML_ATTR_RE.rel)?.toLowerCase();
    const href = attr(tag, HTML_ATTR_RE.href);
    if (href === null || href.length > HTML_MAX_URL_CHARS) {
      continue;
    }
    if (rel === 'canonical' && metadata.canonicalUrl === null) {
      metadata.canonicalUrl = resolveLink(href, baseUrl) ?? href;
    } else if (rel === 'alternate') {
      const hreflang = attr(tag, HTML_ATTR_RE.hreflang);
      const type = attr(tag, HTML_ATTR_RE.type);
      if (hreflang !== null) {
        metadata.hreflangAlternates.push({
          lang: hreflang,
          url: resolveLink(href, baseUrl) ?? href,
        });
      } else if (type !== null && FEED_LINK_MIME_TYPES.has(type.toLowerCase())) {
        metadata.feedUrls.push(resolveLink(href, baseUrl) ?? href);
      }
    }
  }

  for (const script of elementBlocks(html, HTML_SCRIPT_OPENER_RE, HTML_SCRIPT_CLOSERS)) {
    const raw = HTML_JSON_LD_TYPE_RE.test(script.openTag) ? script.inner.trim() : '';
    if (raw.length === 0) {
      continue;
    }
    try {
      metadata.jsonLd.push(JSON.parse(raw));
    } catch {
      // Malformed JSON-LD is common in the wild; skip rather than fail the
      // whole extraction over one bad block.
    }
  }

  return metadata;
}
