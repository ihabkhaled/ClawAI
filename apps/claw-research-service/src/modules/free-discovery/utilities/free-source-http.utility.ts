import { assertSafeRequestUrl } from '@claw/shared-utilities';

import { RESEARCH_BOT_USER_AGENT } from '../../../common/constants/fetch.constants';
import { assertSafeOutboundUrl } from '../../../common/utilities/url-safety.utility';
import { readLimitedBody } from '../../fetch/utilities/limited-body.utility';
import { pinnedFetch } from '../../fetch/utilities/pinned-fetch.utility';
import { followRedirectsSafely } from '../../fetch/utilities/safe-redirect.utility';
import { HTTP_TOO_MANY_REQUESTS } from '../constants/free-discovery.constants';
import { FreeSourceRateLimitedError } from '../errors/free-source-rate-limited.error';
import type { FreeSourceGetOptions } from '../types/free-discovery.types';

/** Throws unless the address is https, portless, on an allowed host and passes the shared SSRF guard. */
export function assertFreeSourceUrl(url: string, hosts: ReadonlySet<string>): void {
  const parsed = URL.canParse(url) ? new URL(url) : null;
  if (
    parsed?.protocol !== 'https:' ||
    parsed.port !== '' ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    !hosts.has(parsed.hostname.toLowerCase())
  ) {
    throw new Error('Free source address refused');
  }
  assertSafeOutboundUrl(url, { allowedHosts: [...hosts] });
  assertSafeRequestUrl(url, hosts);
}

/**
 * One GET to a free public source, as text. Its reply is hostile input: the host is checked before anything is sent,
 * the connection is pinned to the address the SSRF guard approved, a redirect is never followed (these APIs do not
 * redirect), one deadline covers the call, and the body stops at `maxBytes`. Only a 2xx reply is a result; 429 is
 * its own error so the caller can back that source off.
 */
export async function freeSourceGet(url: string, options: FreeSourceGetOptions): Promise<string> {
  assertFreeSourceUrl(url, options.hosts);
  await options.beforeCall();
  const signal = AbortSignal.timeout(options.timeoutMs);
  const { response } = await followRedirectsSafely(
    url,
    async (hopUrl, pin) => {
      assertFreeSourceUrl(hopUrl, options.hosts);
      const hop = await pinnedFetch(hopUrl, pin, {
        signal,
        headers: {
          'User-Agent': RESEARCH_BOT_USER_AGENT,
          Accept: 'application/json, text/plain;q=0.5',
          ...options.headers,
        },
      });
      return { status: hop.status, location: hop.headers.get('location'), response: hop };
    },
    { maxRedirects: 0, allowlist: [] },
  );
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (response.status === HTTP_TOO_MANY_REQUESTS) {
      throw new FreeSourceRateLimitedError(options.label);
    }
    throw new Error(`${options.label} answered HTTP ${String(response.status)}`);
  }
  return (await readLimitedBody(response.body, options.maxBytes)).toString('utf8');
}

/** Parsed JSON body; anything else is an error that names the source, never a crash elsewhere. */
export function parseFreeSourceJson(body: string, label: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new Error(`${label} returned a reply that is not JSON`);
  }
}

/** One line of an index reply as JSON; a line that is not JSON gives null so one bad line never fails the reply. */
export function jsonLineOrNull(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}
