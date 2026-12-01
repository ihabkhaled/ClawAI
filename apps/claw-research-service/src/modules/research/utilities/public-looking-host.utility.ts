import { isIP } from 'node:net';

import { DISCOVERED_HOST_REFUSED_SUFFIXES } from '../../../common/constants/media-research.constants';

/**
 * Defence in depth for addresses a PAGE offers (frontier links, caption tracks):
 * a public name only. IP literals, single-label names (docker services,
 * `localhost`) and internal suffixes are refused before anything is requested.
 * The real SSRF guard (DNS resolution, redirects) is still `FetchService`'s.
 * `new URL` has already normalised forms such as `2130706433`.
 */
export function isPublicLookingHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/u, '');
  return (
    !host.startsWith('[') &&
    isIP(host) === 0 &&
    host.includes('.') &&
    !DISCOVERED_HOST_REFUSED_SUFFIXES.some((suffix) => host.endsWith(suffix))
  );
}
