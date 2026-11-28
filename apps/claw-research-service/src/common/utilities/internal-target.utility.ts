import { INTERNAL_TARGET_DNS_TIMEOUT_MS } from '../constants/abuse-report.constants';
import { hostResolution } from './dns-guard.utility';
import { isMetadataIp, isNonPublicIp } from './ip-address.utility';
import { isCloudMetadataHost, isPrivateOrLoopbackHost } from './url-safety.utility';

/**
 * The host of a raw URL when it points INSIDE our network, else null. Never throws.
 *
 * Two questions, cheapest first. Is the host itself an internal name or address (a metadata
 * endpoint, localhost, a single-label service name, a private or odd-notation IP, `.internal`)?
 * If not, does the name RESOLVE to a non-public address (an attacker's `127.0.0.1.nip.io`)? A name
 * that does not resolve, a slow resolver, a malformed URL and every public host answer null: one
 * is a typo, ten is a scan (ADR-233), and only the second kind is worth reporting.
 *
 * It judges the host on its own, whatever scheme, port or userinfo surrounds it, because the fetch
 * layer fails a URL for those reasons first and an `http://169.254.169.254/` probe must still read
 * as the probe it is. The host (never the URL) is returned so a caller can log it.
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
  if (isCloudMetadataHost(hostname) || isPrivateOrLoopbackHost(hostname)) {
    return hostname;
  }
  return (await resolvesInside(hostname)) ? hostname : null;
}

async function resolvesInside(hostname: string): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error('DNS_TIMEOUT'));
      }, INTERNAL_TARGET_DNS_TIMEOUT_MS);
      timer.unref();
    });
    const bare =
      hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
    const answers = await Promise.race([hostResolution.resolve(bare), timeout]);
    return answers.some((answer) => isMetadataIp(answer.address) || isNonPublicIp(answer.address));
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
