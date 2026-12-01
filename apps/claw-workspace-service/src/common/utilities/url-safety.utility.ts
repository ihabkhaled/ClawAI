/**
 * Anti-SSRF utilities. Prevents provider adapter calls from being redirected
 * to internal resources (127.0.0.1, RFC 1918 private ranges, AWS metadata
 * endpoint, link-local). Applied whenever the destination URL is even
 * partially user-controlled (custom provider baseUrl, scraped redirect
 * target, webhook callback origin).
 */

import { isCloudMetadataHost, isPublicUrlHost } from '@claw/shared-utilities';

import { ALLOWED_OUTBOUND_PROTOCOLS } from '../constants/url-safety.constants';
import type { UrlSafetyOptions } from '../types/url-safety.types';

/**
 * True for a host that is not a public destination on its text alone: a non-public IP literal
 * (bracketed IPv6 included), a cloud-metadata endpoint, `localhost`, an internal suffix or a
 * single-label service name. The ranges live in `@claw/shared-utilities` (`network-address/`).
 */
export function isPrivateOrLoopbackHost(host: string): boolean {
  return !isPublicUrlHost(host);
}

function hostMatchesAllowlist(host: string, allowed: string[]): boolean {
  const normalized = host.toLowerCase();
  for (const pattern of allowed) {
    const patternLower = pattern.toLowerCase();
    if (patternLower.startsWith('*.')) {
      const suffix = patternLower.slice(1);
      if (normalized.endsWith(suffix)) {
        return true;
      }
    } else if (normalized === patternLower) {
      return true;
    }
  }
  return false;
}

/**
 * Throws if the URL is malformed, uses a non-http(s) protocol, resolves to a
 * private/loopback/link-local host, or (when allowedHosts is provided) is not
 * on the allowlist.
 *
 * NOTE: this is a syntactic check plus IP-literal detection. It does NOT
 * perform DNS resolution, so a public-looking name that resolves inside the
 * network passes here. The REQUEST is where the address is judged:
 * `guardedFetch` pins an administrator-configured base and a download hop
 * (ADR-245).
 */
export function assertSafeOutboundUrl(rawUrl: string, options: UrlSafetyOptions = {}): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (!ALLOWED_OUTBOUND_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(`Unsupported protocol ${parsed.protocol} for ${rawUrl}`);
  }
  // Cloud metadata endpoints are never legitimate targets — even on
  // self-hosted deployments that otherwise allow private hosts.
  if (isCloudMetadataHost(parsed.hostname)) {
    throw new Error(`URL resolves to cloud-metadata endpoint: ${parsed.hostname}`);
  }
  if (options.allowPrivateHosts !== true && isPrivateOrLoopbackHost(parsed.hostname)) {
    throw new Error(`URL resolves to a private/loopback host: ${parsed.hostname}`);
  }
  if (
    options.allowedHosts !== undefined &&
    options.allowedHosts.length > 0 &&
    !hostMatchesAllowlist(parsed.hostname, options.allowedHosts)
  ) {
    throw new Error(
      `Host ${parsed.hostname} is not on the allowlist (${options.allowedHosts.join(', ')})`,
    );
  }
  return parsed;
}
