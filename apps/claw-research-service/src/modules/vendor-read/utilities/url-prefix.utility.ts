/** invariant(wire): a fixed link prefix is an https origin with at most three short plain path segments. */
const PREFIX_SEGMENTS_MAX = 3;
const PREFIX_MAX_CHARS = 100;
const PLAIN_SEGMENT = /^[A-Za-z0-9._~-]{1,40}$/u;

/** True for `https://host` or `https://host/a/b`: no login, port, query, fragment or trailing slash. */
export function isSafeUrlPrefix(value: string): boolean {
  if (value.length > PREFIX_MAX_CHARS || value.endsWith('/')) {
    return false;
  }
  try {
    const url = new URL(value);
    const segments = url.pathname
      .split('/')
      .slice(1)
      .filter((s) => s !== '');
    return (
      url.protocol === 'https:' &&
      url.username === '' &&
      url.password === '' &&
      url.port === '' &&
      url.search === '' &&
      url.hash === '' &&
      `${url.origin}${url.pathname === '/' ? '' : url.pathname}` === value &&
      segments.length <= PREFIX_SEGMENTS_MAX &&
      segments.every((segment) => PLAIN_SEGMENT.test(segment))
    );
  } catch {
    return false;
  }
}
