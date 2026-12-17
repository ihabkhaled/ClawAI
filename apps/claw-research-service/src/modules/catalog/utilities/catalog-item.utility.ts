import {
  CATALOG_ITEM_SUMMARY_MAX_LENGTH,
  CATALOG_ITEM_TITLE_MAX_LENGTH,
  CATALOG_ITEM_URL_MAX_LENGTH,
} from '../constants/catalog.constants';
import { HTML_TAG_STRIP_RE, WHITESPACE_RE } from '../constants/catalog-reader.constants';
import type { CatalogFeedItem } from '../types/catalog.types';

/** Page text made safe to carry: tags removed, whitespace collapsed, cut to `max`. Never an instruction. */
export function cleanItemText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const text = value.replaceAll(HTML_TAG_STRIP_RE, ' ').replaceAll(WHITESPACE_RE, ' ').trim();
  return text.length === 0 ? null : text.slice(0, max);
}

/** An absolute http(s) address from a feed value, or null: no credentials, no other scheme, no oversize. */
export function resolveItemUrl(raw: unknown, base: string): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > CATALOG_ITEM_URL_MAX_LENGTH) {
    return null;
  }
  try {
    const url = new URL(raw.trim(), base);
    const web = url.protocol === 'https:' || url.protocol === 'http:';
    return web && url.username === '' && url.password === '' ? url.href : null;
  } catch {
    return null;
  }
}

/** A date text kept only when it parses; the raw text is never passed on. */
export function isoDateOrNull(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 64) {
    return null;
  }
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

export function buildItem(input: {
  url: unknown;
  base: string;
  title?: unknown;
  date?: unknown;
  summary?: unknown;
}): CatalogFeedItem | null {
  const url = resolveItemUrl(input.url, input.base);
  if (url === null) {
    return null;
  }
  return {
    url,
    title: cleanItemText(input.title, CATALOG_ITEM_TITLE_MAX_LENGTH),
    publishedAt: isoDateOrNull(input.date),
    summary: cleanItemText(input.summary, CATALOG_ITEM_SUMMARY_MAX_LENGTH),
  };
}

/** Items with a repeated address dropped (first wins), at most `max`. */
export function uniqueItems(
  items: readonly (CatalogFeedItem | null)[],
  max: number,
): CatalogFeedItem[] {
  const seen = new Set<string>();
  const kept: CatalogFeedItem[] = [];
  for (const item of items) {
    if (item !== null && !seen.has(item.url)) {
      seen.add(item.url);
      kept.push(item);
    }
    if (kept.length >= max) {
      break;
    }
  }
  return kept;
}
