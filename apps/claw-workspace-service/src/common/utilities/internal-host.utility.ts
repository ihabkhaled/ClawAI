import { isPublicUrlHost } from '@claw/shared-utilities';

/**
 * The host of a raw URL when it names something inside a network, else null. Syntax only (no DNS),
 * used to tell a probe from a typo when a user's URL has already been refused (ADR-233): a
 * metadata, loopback, private or special-purpose address in any notation the URL parser accepts, a
 * single-label service name (`http://claw-auth-service:4001`) or an internal suffix. The scheme,
 * port and userinfo are ignored. A public host, and a string that is no URL, answer null.
 */
export function internalHostOf(rawUrl: string): string | null {
  let hostname: string;
  try {
    hostname = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
  return hostname === '' || isPublicUrlHost(hostname) ? null : hostname;
}
