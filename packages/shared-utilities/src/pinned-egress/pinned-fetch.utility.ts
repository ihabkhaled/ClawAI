import {
  PINNED_BODY_HEADERS,
  PINNED_MAX_REDIRECTS,
  PINNED_ORIGIN_BOUND_HEADERS,
  PINNED_PROTOCOLS,
  PINNED_REDIRECT_STATUSES,
} from './pinned-egress.constants';
import { PinnedEgressError } from './pinned-egress.error';
import { PinnedEgressErrorCode } from './pinned-egress-error-code.enum';
import { sendPinnedRequest } from './pinned-request.utility';
import { resolveApprovedAddresses } from './resolve-approved-addresses.utility';
import type { PinnedExchange, PinnedFetchOptions } from './pinned-egress.types';

/**
 * `fetch` for a URL the platform did not choose (a link in a provider's answer, a redirect
 * target, a base URL typed into an admin screen). For every request, the first and each redirect
 * hop alike: http(s) only, no credentials in the URL, the host resolved once, every answer
 * checked, and the connection made to a checked address only. No environment proxy is used.
 *
 * Differences from `fetch`: nothing private is reachable unless `options.allowPrivate` says so,
 * a cloud-metadata address never is, `redirect` defaults to `'error'`, and the whole request
 * body is read into memory before it is sent.
 *
 * A host this deployment itself configured (a `*_SERVICE_URL`, a constant) needs none of this:
 * see `isPlatformChosenHost`.
 */
export async function pinnedFetch(
  input: string | URL,
  init: RequestInit = {},
  options: PinnedFetchOptions = {},
): Promise<Response> {
  const mode = init.redirect ?? 'error';
  const limit = options.maxRedirects ?? PINNED_MAX_REDIRECTS;
  let url = checkedUrl(input, undefined, options);
  let exchange = await toExchange(url, init);

  for (let hop = 0; ; hop += 1) {
    const response = await sendOnce(url, exchange, options);
    const location = response.headers.get('location');
    if (mode === 'manual' || !PINNED_REDIRECT_STATUSES.has(response.status) || location === null) {
      return response;
    }
    await response.body?.cancel();
    if (mode === 'error') {
      throw new PinnedEgressError(
        PinnedEgressErrorCode.REDIRECT_REFUSED,
        `${url.host} answered with a redirect`,
      );
    }
    if (hop >= limit) {
      throw new PinnedEgressError(
        PinnedEgressErrorCode.TOO_MANY_REDIRECTS,
        `more than ${String(limit)} redirects`,
      );
    }
    const next = checkedUrl(location, url, options);
    exchange = redirected(exchange, response.status, next.origin === url.origin);
    url = next;
  }
}

async function sendOnce(
  url: URL,
  exchange: PinnedExchange,
  options: PinnedFetchOptions,
): Promise<Response> {
  const allow = options.allowPrivate ?? false;
  const addresses = await resolveApprovedAddresses(url.hostname, {
    allowPrivate: typeof allow === 'function' ? allow(url) : allow,
    resolve: options.resolve,
    dnsTimeoutMs: options.dnsTimeoutMs,
  });
  exchange.signal?.throwIfAborted();
  return sendPinnedRequest(url, addresses, { ...exchange, idleTimeoutMs: options.idleTimeoutMs });
}

function checkedUrl(input: string | URL, base: URL | undefined, options: PinnedFetchOptions): URL {
  let url: URL;
  try {
    url = new URL(input, base);
  } catch {
    throw new PinnedEgressError(PinnedEgressErrorCode.INVALID_URL, 'not an absolute URL');
  }
  const httpsOnly = options.httpsOnly === true;
  if (!PINNED_PROTOCOLS.has(url.protocol) || (httpsOnly && url.protocol !== 'https:')) {
    throw new PinnedEgressError(
      PinnedEgressErrorCode.BLOCKED_PROTOCOL,
      `refusing protocol ${url.protocol}`,
    );
  }
  if (url.username !== '' || url.password !== '') {
    throw new PinnedEgressError(
      PinnedEgressErrorCode.URL_CREDENTIALS,
      'refusing a URL with embedded credentials',
    );
  }
  return url;
}

/** Lets the platform's `Request` turn any body type into bytes and its content type. */
async function toExchange(url: URL, init: RequestInit): Promise<PinnedExchange> {
  const request = new Request(url, {
    method: init.method,
    headers: init.headers,
    body: init.body,
  });
  const body = request.body === null ? null : Buffer.from(await request.arrayBuffer());
  return {
    method: request.method,
    headers: new Headers(request.headers),
    body,
    signal: init.signal ?? undefined,
  };
}

/** What `fetch` would send next, minus anything bound to the origin that was left. */
function redirected(exchange: PinnedExchange, status: number, sameOrigin: boolean): PinnedExchange {
  const headers = new Headers(exchange.headers);
  if (!sameOrigin) {
    for (const name of PINNED_ORIGIN_BOUND_HEADERS) {
      headers.delete(name);
    }
  }
  const becomesGet =
    (status === 303 && exchange.method !== 'HEAD') ||
    ((status === 301 || status === 302) && exchange.method === 'POST');
  if (!becomesGet) {
    return { ...exchange, headers };
  }
  for (const name of PINNED_BODY_HEADERS) {
    headers.delete(name);
  }
  return { ...exchange, method: 'GET', body: null, headers };
}
