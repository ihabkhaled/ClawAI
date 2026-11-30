import { declaredHost, isPublicUrlHost } from '@claw/shared-utilities';

/**
 * The allowlist for downloading an image the PROVIDER named.
 *
 * Every other outbound call in this service goes to a host somebody configured:
 * a `*_SERVICE_URL`, a connector's `baseUrl`, a constant. `assertSafeRequestUrl`
 * checks those against an allowlist because an allowlist is answerable there.
 * This one call is different. dall-e-2 and dall-e-3 return a LINK instead of
 * base64, and that link points at a per-request blob host which is not
 * `api.openai.com` and cannot be enumerated in advance. Declaring the host of
 * the URL we are about to fetch would allowlist whatever the response said,
 * which is not a check at all.
 *
 * So the check here is the other shape — the one research-service uses for a
 * URL a user typed: accept any PUBLIC host, refuse every private, loopback and
 * link-local one. That is what actually constrains this call; the returned set
 * then lets `assertSafeRequestUrl` do the rest (protocol, embedded
 * credentials, cloud metadata, no redirect following) instead of standing the
 * whole guard down.
 *
 * It is a syntactic check on the host, not a DNS resolution, so a public name
 * that resolves to a private address still gets through. That residual gap is
 * the platform-wide one recorded as TD-031, and it needs a connect-time agent,
 * not a third copy of this function.
 *
 * Throws rather than returning an empty set: a malformed or private-facing
 * image URL is a refused download, not a silently unallowlisted one.
 */
export function providerImageDownloadHosts(url: string): ReadonlySet<string> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('providerImageDownloadHosts: refusing an image URL that is not absolute');
  }
  if (!isPublicUrlHost(parsed.hostname)) {
    throw new Error(
      `providerImageDownloadHosts: refusing a private image host: ${parsed.hostname}`,
    );
  }
  return declaredHost(url);
}
