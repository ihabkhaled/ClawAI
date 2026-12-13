// Which address a vendor-link download may ask for. Pure; every value is untrusted.

import { isIP } from 'node:net';

import {
  HIGHLIGHT_SOURCE_FETCH_LINK_HOST_SUFFIXES,
  HIGHLIGHT_SOURCE_FETCH_LINK_MAX_CHARS,
} from '../../source-fetch/constants/highlight-source-fetch-vendor.constants';
import { HIGHLIGHT_FETCH_SIZE_PATTERN } from '../constants/highlight-fetch.constants';

/** The vendor's own domain or one of its subdomains. A host of another company (a CDN, a video host) is not. */
export function isHighlightFetchHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return HIGHLIGHT_SOURCE_FETCH_LINK_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`),
  );
}

/**
 * The address to ask for, or null: https only, the default port (a stated `:443` reads as none), no
 * credentials, a host name (never an IP literal) on the vendor's domain. `base` resolves a redirect's
 * relative `Location`; the result is judged exactly like the first address.
 */
export function highlightFetchTarget(value: string, base?: URL): URL | null {
  if (value.length > HIGHLIGHT_SOURCE_FETCH_LINK_MAX_CHARS || !URL.canParse(value, base)) {
    return null;
  }
  const url = new URL(value, base);
  const isPlain =
    url.protocol === 'https:' && url.port === '' && url.username === '' && url.password === '';
  const isNamed = !url.hostname.startsWith('[') && isIP(url.hostname) === 0;
  return isPlain && isNamed && isHighlightFetchHost(url.hostname) ? url : null;
}

/** The host a refused redirect named, for a log line: never its path or query (they carry the signed link). */
export function highlightRedirectHost(location: string | null, base: URL): string {
  if (location === null) return 'none';
  if (location.length > HIGHLIGHT_SOURCE_FETCH_LINK_MAX_CHARS || !URL.canParse(location, base)) {
    return 'invalid';
  }
  const url = new URL(location, base);
  return `${url.protocol}//${url.host}`;
}

/** A stated size, or null when absent or not plain digits. */
export function highlightFetchStatedBytes(header: string | undefined): bigint | null {
  return header !== undefined && HIGHLIGHT_FETCH_SIZE_PATTERN.test(header) ? BigInt(header) : null;
}
