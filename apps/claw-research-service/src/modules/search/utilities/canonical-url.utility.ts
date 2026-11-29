import { trimTrailing } from '../../../common/utilities/trim-trailing.utility';

const TRACKING_PARAMS: ReadonlySet<string> = new Set([
  'fbclid',
  'gclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'ref',
  'ref_src',
]);

/**
 * Same page, same key.
 *
 * Drops the scheme, the fragment, a leading www, default ports, tracking
 * parameters and a trailing slash, lowercases the host and sorts what is left
 * of the query. Keeps the path case: plenty of sites serve different content
 * from paths that differ only in case.
 *
 * Linear in the URL (2026-11-29): deleting the tracking names one by one re-wrote
 * the whole query each time (20,000 of them took 21 s), and a slash-trim pattern
 * took 16 s on a 200,000-slash path.
 */
export function canonicalUrlKey(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    const kept = new URLSearchParams(
      [...url.searchParams].filter(([key]) => !isTrackingParam(key)),
    );
    kept.sort();
    const query = kept.toString();
    const host = url.host.toLowerCase().replace(/^www\./u, '');
    const path = trimTrailing(url.pathname, '/');
    return `${host}${path}${query.length > 0 ? `?${query}` : ''}`;
  } catch {
    // Not parseable as a URL: compare it as the opaque string it is rather
    // than dropping the result.
    return rawUrl.trim().toLowerCase();
  }
}

function isTrackingParam(key: string): boolean {
  const lower = key.toLowerCase();
  return lower.startsWith('utm_') || TRACKING_PARAMS.has(lower);
}
