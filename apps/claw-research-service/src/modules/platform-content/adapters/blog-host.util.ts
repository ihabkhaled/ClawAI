const LABEL = /^[a-z0-9-]{1,63}$/u;

/**
 * The single label in front of `.<apex>` (`name.substack.com` gives `name`), or null. The host must END with
 * `.<apex>` exactly: `medium.com.evil.com`, `evilsubstack.com` and `a.b.substack.com` give null.
 */
export function subdomainOf(url: URL, apex: string, reserved: ReadonlySet<string>): string | null {
  const host = url.hostname.toLowerCase();
  const suffix = `.${apex}`;
  if (!host.endsWith(suffix)) {
    return null;
  }
  const label = host.slice(0, -suffix.length);
  const edgeOk = !label.startsWith('-') && !label.endsWith('-');
  return LABEL.test(label) && edgeOk && !reserved.has(label) ? label : null;
}

/** True for the apex itself or `www.` + apex. */
export function isApex(url: URL, apex: string): boolean {
  const host = url.hostname.toLowerCase();
  return host === apex || host === `www.${apex}`;
}

/** Path segments, empty ones dropped. */
export function segments(url: URL): string[] {
  return url.pathname.split('/').filter((part) => part.length > 0);
}

export const SLUG = /^[\w.~-]{1,250}$/u;

/** A path segment that is safe to put into a request path (no slash, no dot-dot). */
export function isSafeSegment(value: string): boolean {
  return SLUG.test(value) && value !== '.' && value !== '..';
}
