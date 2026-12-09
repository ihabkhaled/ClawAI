import { PLATFORM_CONTENT_MAX_URL_CHARS } from '../constants/platform-content.constants';

/** A plain public http(s) URL: no credentials, no odd port, bounded length. null otherwise. */
export function parsePlatformUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > PLATFORM_CONTENT_MAX_URL_CHARS) {
    return null;
  }
  try {
    const url = new URL(trimmed);
    const plain = url.protocol === 'https:' || url.protocol === 'http:';
    return plain && url.username === '' && url.password === '' && url.port === '' ? url : null;
  } catch {
    return null;
  }
}

/** Lower-case host without a leading `www.` / `m.` / `mobile.`. */
export function bareHost(url: URL): string {
  return url.hostname.toLowerCase().replace(/^(?:www|m|mobile)\./u, '');
}

/** True when the bare host is one of `names` (exact) or a sub-domain of one. */
export function hostIs(url: URL, ...names: readonly string[]): boolean {
  const host = bareHost(url);
  return names.some((name) => host === name || host.endsWith(`.${name}`));
}

/** The non-empty path segments, percent-decoding left alone. */
export function pathSegments(url: URL): string[] {
  return url.pathname.split('/').filter((part) => part.length > 0);
}
