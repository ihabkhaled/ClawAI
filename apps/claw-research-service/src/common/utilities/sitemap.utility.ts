import {
  HTML_ATTR_RE,
  HTML_ENTITY_MAP,
  HTML_ENTITY_RE,
  HTML_MAX_URL_CHARS,
} from '../constants/html-extract.constants';
import {
  SITEMAP_ALTERNATE_LINK_OPENER_RE,
  SITEMAP_ALTERNATE_REL_RE,
  SITEMAP_CDATA_RE,
  SITEMAP_CHANGEFREQ_OPENER_RE,
  SITEMAP_CLOSERS,
  SITEMAP_INDEX_ROOT_RE,
  SITEMAP_LASTMOD_OPENER_RE,
  SITEMAP_LOC_OPENER_RE,
  SITEMAP_PRIORITY_OPENER_RE,
  SITEMAP_SITEMAP_ENTRY_OPENER_RE,
  SITEMAP_URL_ENTRY_OPENER_RE,
  SITEMAP_URLSET_ROOT_RE,
} from '../constants/sitemap.constants';
import { elementBlocks, openTags } from './html-scan.utility';
import type { HreflangAlternate } from '../types/html-extract.types';
import type {
  SitemapIndexEntry,
  SitemapParseResult,
  SitemapUrlEntry,
} from '../types/sitemap.types';

/**
 * A `sitemap.xml` (or `sitemap_index.xml`) parser covering the sitemaps.org
 * schema plus the hreflang extension. No XML library: the format is regular
 * enough (no attributes on the tags this reads, aside from the hreflang
 * links) that the same hand-rolled tag-matching already used for Bing's RSS
 * fallback (`ollama-web.adapter.ts`) covers it, without a new dependency.
 *
 * Gzip-compressed sitemaps are NOT decompressed here — the caller must hand
 * over already-decompressed text. Recursing into a `sitemapindex`'s nested
 * sitemaps is the crawl orchestrator's job (it needs to fetch each one),
 * not this pure parser's.
 */
export function parseSitemapXml(xml: string): SitemapParseResult {
  if (SITEMAP_INDEX_ROOT_RE.test(xml)) {
    return { kind: 'sitemapindex', sitemaps: parseSitemapIndexEntries(xml) };
  }
  if (SITEMAP_URLSET_ROOT_RE.test(xml)) {
    return { kind: 'urlset', entries: parseUrlsetEntries(xml) };
  }
  return { kind: 'unrecognized' };
}

function parseSitemapIndexEntries(xml: string): SitemapIndexEntry[] {
  const entries: SitemapIndexEntry[] = [];
  for (const { inner } of elementBlocks(xml, SITEMAP_SITEMAP_ENTRY_OPENER_RE, SITEMAP_CLOSERS)) {
    const loc = readLocation(inner);
    if (loc === null) {
      continue;
    }
    entries.push({ loc, lastmod: readTagText(inner, SITEMAP_LASTMOD_OPENER_RE) });
  }
  return entries;
}

function parseUrlsetEntries(xml: string): SitemapUrlEntry[] {
  const entries: SitemapUrlEntry[] = [];
  for (const { inner } of elementBlocks(xml, SITEMAP_URL_ENTRY_OPENER_RE, SITEMAP_CLOSERS)) {
    const loc = readLocation(inner);
    if (loc === null) {
      continue;
    }
    entries.push({
      loc,
      lastmod: readTagText(inner, SITEMAP_LASTMOD_OPENER_RE),
      changefreq: readTagText(inner, SITEMAP_CHANGEFREQ_OPENER_RE),
      priority: parsePriority(readTagText(inner, SITEMAP_PRIORITY_OPENER_RE)),
      hreflangAlternates: parseHreflangAlternates(inner),
    });
  }
  return entries;
}

function parseHreflangAlternates(urlBlock: string): HreflangAlternate[] {
  const alternates: HreflangAlternate[] = [];
  for (const { tag } of openTags(urlBlock, SITEMAP_ALTERNATE_LINK_OPENER_RE)) {
    if (!SITEMAP_ALTERNATE_REL_RE.test(tag)) {
      continue;
    }
    const hreflangMatch = tag.match(HTML_ATTR_RE.hreflang);
    const hrefMatch = tag.match(HTML_ATTR_RE.href);
    const hreflang = hreflangMatch?.[1];
    const href = hrefMatch?.[1];
    if (hreflang !== undefined && href !== undefined) {
      alternates.push({ lang: hreflang, url: decodeXmlText(href) });
    }
  }
  return alternates;
}

function parsePriority(raw: string | null): number | null {
  if (raw === null) {
    return null;
  }
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : null;
}

/** The entry's address, or null when it is missing or too long to be one. */
function readLocation(block: string): string | null {
  const loc = readTagText(block, SITEMAP_LOC_OPENER_RE);
  return loc === null || loc.length > HTML_MAX_URL_CHARS ? null : loc;
}

function readTagText(container: string, opener: RegExp): string | null {
  const raw = elementBlocks(container, opener, SITEMAP_CLOSERS, 1).at(0)?.inner;
  if (raw === undefined) {
    return null;
  }
  const trimmed = raw.trim();
  const cdataMatch = trimmed.match(SITEMAP_CDATA_RE);
  const unwrapped = cdataMatch?.[1] ?? trimmed;
  return decodeXmlText(unwrapped.trim());
}

function decodeXmlText(value: string): string {
  return value.replaceAll(
    HTML_ENTITY_RE,
    (match, entity: string) => HTML_ENTITY_MAP.get(entity) ?? match,
  );
}
