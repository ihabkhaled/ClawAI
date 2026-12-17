import { HTML_MAX_URL_CHARS } from '../../../common/constants/html-extract.constants';
import { elementBlocks } from '../../../common/utilities/html-scan.utility';
import { parseSitemapXml } from '../../../common/utilities/sitemap.utility';
import {
  NEWS_SITEMAP_CLOSERS,
  NEWS_SITEMAP_DATE_OPENER_RE,
  NEWS_SITEMAP_LOC_OPENER_RE,
  NEWS_SITEMAP_NEWS_OPENER_RE,
  NEWS_SITEMAP_TITLE_OPENER_RE,
  NEWS_SITEMAP_URL_OPENER_RE,
  XML_CDATA_RE,
} from '../constants/catalog-reader.constants';
import { buildItem, uniqueItems } from './catalog-item.utility';
import type { CatalogFeedItem } from '../types/catalog.types';

export type NewsSitemapResult =
  | { kind: 'news'; items: CatalogFeedItem[] }
  | { kind: 'urlset'; items: CatalogFeedItem[] }
  | { kind: 'index'; sitemaps: string[] }
  | { kind: 'none' };

function textOf(block: string, opener: RegExp): string | null {
  const raw = elementBlocks(block, opener, NEWS_SITEMAP_CLOSERS, 1).at(0)?.inner.trim();
  return raw === undefined || raw.length === 0 || raw.length > HTML_MAX_URL_CHARS
    ? null
    : (raw.match(XML_CDATA_RE)?.[1]?.trim() ?? raw);
}

function newsItems(xml: string, base: string, max: number): CatalogFeedItem[] {
  const items: (CatalogFeedItem | null)[] = [];
  for (const { inner } of elementBlocks(xml, NEWS_SITEMAP_URL_OPENER_RE, NEWS_SITEMAP_CLOSERS)) {
    const news = elementBlocks(inner, NEWS_SITEMAP_NEWS_OPENER_RE, NEWS_SITEMAP_CLOSERS, 1).at(0);
    if (news === undefined) {
      continue;
    }
    items.push(
      buildItem({
        url: textOf(inner, NEWS_SITEMAP_LOC_OPENER_RE),
        base,
        title: textOf(news.inner, NEWS_SITEMAP_TITLE_OPENER_RE),
        date: textOf(news.inner, NEWS_SITEMAP_DATE_OPENER_RE),
      }),
    );
  }
  return uniqueItems(items, max);
}

/**
 * A sitemap body as a reader sees it: a news sitemap (`news:news` blocks: title and publication date), a plain URL set
 * (newest `lastmod` first, no titles), or an index that names further sitemaps. Anything else is `none`.
 */
export function readNewsSitemap(xml: string, base: string, max: number): NewsSitemapResult {
  const news = newsItems(xml, base, max);
  if (news.length > 0) {
    return { kind: 'news', items: news };
  }
  const parsed = parseSitemapXml(xml);
  if (parsed.kind === 'sitemapindex') {
    return { kind: 'index', sitemaps: parsed.sitemaps.map((entry) => entry.loc) };
  }
  if (parsed.kind !== 'urlset') {
    return { kind: 'none' };
  }
  const ordered = [...parsed.entries].sort((a, b) =>
    (b.lastmod ?? '').localeCompare(a.lastmod ?? ''),
  );
  return {
    kind: 'urlset',
    items: uniqueItems(
      ordered.map((entry) => buildItem({ url: entry.loc, base, date: entry.lastmod })),
      max,
    ),
  };
}
