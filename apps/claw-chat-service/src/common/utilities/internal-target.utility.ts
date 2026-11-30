import { isPublicIpAddress, isPublicUrlHost, unbracketHost } from '@claw/shared-utilities';

import { hostLookup, INTERNAL_TARGET_DNS_TIMEOUT_MS } from '../constants/internal-target.constants';

async function resolvesInside(hostname: string): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('DNS_TIMEOUT')), INTERNAL_TARGET_DNS_TIMEOUT_MS);
      timer.unref();
    });
    const answers = await Promise.race([hostLookup.resolve(unbracketHost(hostname)), timeout]);
    return answers.some((address) => !isPublicIpAddress(address));
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The host of a URL when it points INSIDE our network (a metadata endpoint, loopback, a private or oddly written
 * IP, a single-label or internal-suffix name, or a name that resolves to one), else null. A dead name, a slow
 * resolver or a public host is null: only an internal target counts as an abuse signal (ADR-233). Never throws.
 */
export async function internalHostOf(rawUrl: string): Promise<string | null> {
  let hostname: string;
  try {
    hostname = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (hostname === '') {
    return null;
  }
  if (!isPublicUrlHost(hostname)) {
    return hostname;
  }
  return (await resolvesInside(hostname)) ? hostname : null;
}
