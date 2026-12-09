import { isSafeSegment, segments } from './blog-host.util';

/**
 * The only news hosts whose public article HTML was fetched cleanly (probe 2026-12-06 plus one GET each on
 * 2026-12-06): www.bbc.com and arstechnica.com. theguardian.com (1.4 MB page, over the 1 MiB read cap),
 * apnews.com (403), reuters.com (blocks) and nytimes.com (paywall) are NOT listed; npr.org and aljazeera.com
 * timed out. A host is added only after one verified GET.
 */
export const BBC_SECTIONS: ReadonlySet<string> = new Set([
  'news',
  'sport',
  'future',
  'culture',
  'travel',
  'worklife',
  'innovation',
]);
export const YEAR = /^\d{4}$/u;
export const CHALLENGE = /just a moment|attention required|enable javascript and cookies/iu;

export function articlePath(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  const parts = segments(url);
  if (!parts.every(isSafeSegment)) {
    return null;
  }
  if (host === 'www.bbc.com' && parts.length >= 2 && BBC_SECTIONS.has(parts[0] ?? '')) {
    return `/${parts.join('/')}`;
  }
  if (host === 'arstechnica.com' && parts.length >= 4 && YEAR.test(parts[1] ?? '')) {
    return `/${parts.join('/')}/`;
  }
  return null;
}
