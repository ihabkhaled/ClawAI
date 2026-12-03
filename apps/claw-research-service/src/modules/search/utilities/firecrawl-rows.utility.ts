import type { FirecrawlSearchRow } from '../types/firecrawl.types';

/**
 * The result rows of a Firecrawl search answer. `/v2/search` puts one list per source under `data`
 * (`data.web`); the older shape put the list in `data` itself. No `data`, or no `web` list, is no
 * results; anything else is an answer we cannot read (`null`). Rows without an address are skipped.
 */
export function firecrawlRows(body: unknown): FirecrawlSearchRow[] | null {
  if (!isRecord(body)) {
    return null;
  }
  const data = body['data'] ?? [];
  const list = Array.isArray(data) || !isRecord(data) ? data : (data['web'] ?? []);
  return Array.isArray(list) ? list.filter(hasAddress) : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hasAddress(row: unknown): row is FirecrawlSearchRow {
  return isRecord(row) && typeof row['url'] === 'string';
}
