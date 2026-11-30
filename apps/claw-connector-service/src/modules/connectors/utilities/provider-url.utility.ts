import { isPublicUrlHost } from '@claw/shared-utilities';

/**
 * A provider-definition link must be a public https URL. The host ranges (IPv4, IPv6, internal
 * and metadata names) live in `@claw/shared-utilities` (`network-address/`).
 *
 * Text only: a public-looking name that resolves inside the network passes here. This does NOT
 * apply to a connector's own `baseUrl`, which an administrator may point at a local runtime.
 */
export function isAllowedCloudProviderUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  return (
    url.protocol === 'https:' &&
    url.username.length === 0 &&
    url.password.length === 0 &&
    isPublicUrlHost(url.hostname)
  );
}

export function isSafeEndpointPath(value: string): boolean {
  return value.startsWith('/') && !value.startsWith('//') && !value.includes('\\');
}
