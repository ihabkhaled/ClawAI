/** A name that does not answer in this long is treated as unresolvable. */
export const PINNED_DNS_TIMEOUT_MS = 5_000;

/** Node's own code for an unresolvable name, for callers that classify transport errors. */
export const PINNED_UNRESOLVED_SOCKET_CODE = 'ENOTFOUND';

export const PINNED_MAX_REDIRECTS = 5;

export const PINNED_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

export const PINNED_REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/** Statuses a `Response` may not carry a body for. */
export const PINNED_BODYLESS_STATUSES: ReadonlySet<number> = new Set([204, 205, 304]);

/**
 * What `fetch` sends when the caller says nothing (some provider front ends refuse a request
 * with no `User-Agent`). A caller's own header replaces each one.
 */
export const PINNED_DEFAULT_HEADERS: Readonly<Record<string, string>> = {
  accept: '*/*',
  'accept-encoding': 'gzip, deflate, br',
  'user-agent': 'node',
};

/** `fetch`'s own headers and body timeouts: the longest a pinned socket may carry nothing. */
export const PINNED_IDLE_TIMEOUT_MS = 300_000;

/** Never forwarded to another origin on a redirect. */
export const PINNED_ORIGIN_BOUND_HEADERS: readonly string[] = [
  'authorization',
  'cookie',
  'proxy-authorization',
];

/** Describe a body that a redirect turned into a GET. */
export const PINNED_BODY_HEADERS: readonly string[] = [
  'content-type',
  'content-length',
  'content-encoding',
  'content-language',
  'content-location',
];

export const PINNED_PROXY_HOST = '127.0.0.1';

export const PINNED_PROXY_CONNECT_TIMEOUT_MS = 15_000;

/** A tunnel or a forwarded request with no traffic for this long is closed. */
export const PINNED_PROXY_IDLE_TIMEOUT_MS = 120_000;

export const PINNED_PROXY_MAX_HEADER_BYTES = 65_536;

/** Hop-by-hop headers a forwarding proxy must not pass on. */
export const PINNED_PROXY_HOP_HEADERS: ReadonlySet<string> = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);
