import { parseFeedXml } from '../../../common/utilities/feed.utility';
import { buildItem, uniqueItems } from './catalog-item.utility';
import type { CatalogFeedItem } from '../types/catalog.types';

export type ParsedFeed = { kind: 'rss' | 'atom'; items: CatalogFeedItem[] };

/** RSS 2.0 or Atom to items; null when the body is neither (a sitemap, an error page, HTML). */
export function feedItemsFromXml(xml: string, base: string, max: number): ParsedFeed | null {
  const parsed = parseFeedXml(xml);
  if (parsed.kind === 'unrecognized') {
    return null;
  }
  const items = uniqueItems(
    parsed.entries.map((entry) =>
      buildItem({ url: entry.url, base, title: entry.title, date: entry.publishedAt }),
    ),
    max,
  );
  return { kind: parsed.kind, items };
}
