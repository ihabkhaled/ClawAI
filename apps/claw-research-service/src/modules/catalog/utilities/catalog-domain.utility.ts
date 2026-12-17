import { isPlatformDomain } from '../../platforms/utilities/platform-shape.utility';

/**
 * A bare host name from whatever an admin pasted: scheme, `www.`, path, query and port are dropped, the rest is lower
 * case. Null when what is left is not a usable domain (`isPlatformDomain`).
 */
export function normalizeCatalogDomain(input: string): string | null {
  let value = input.trim().toLowerCase();
  const scheme = value.indexOf('://');
  if (scheme !== -1) {
    value = value.slice(scheme + 3);
  }
  for (const stop of ['/', '?', '#']) {
    const at = value.indexOf(stop);
    value = at === -1 ? value : value.slice(0, at);
  }
  const portAt = value.lastIndexOf(':');
  value = portAt === -1 ? value : value.slice(0, portAt);
  value = value.startsWith('www.') ? value.slice(4) : value;
  return isPlatformDomain(value) ? value : null;
}

export function catalogHomeUrl(domain: string): string {
  return `https://${domain}/`;
}

/** `a.example.com` is on `example.com`; `badexample.com` is not. */
export function hostIsOnDomain(host: string, domain: string): boolean {
  const clean = host.toLowerCase();
  return clean === domain || clean.endsWith(`.${domain}`);
}
