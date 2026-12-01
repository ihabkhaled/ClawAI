import { Logger } from '@nestjs/common';
import { assertSafeRequestUrl, isPlatformChosenHost } from '@claw/shared-utilities';
import { DEFAULT_HTTP_TIMEOUT_MS } from '../constants';
import { type HttpRequestOptions, type HttpResponse } from '../types';
import { outboundResolution, outboundTransport } from '../constants/outbound.constants';

const logger = new Logger('HttpUtility');

// `response.json()` on a body that is not JSON throws SyntaxError, whose message
// ("Unexpected end of JSON input") names neither the URL nor the status — an
// operator reading it in a toast learns nothing. A 404 page, an HTML error from
// a proxy, and an empty body all arrive here, so the parse is guarded and the
// failure is re-stated in terms the caller can act on.
function parseJsonBody<T>(url: string, status: number, bodyText: string): T {
  try {
    return JSON.parse(bodyText) as T;
  } catch {
    const snippet = bodyText.trim().slice(0, 200);
    const detail = snippet.length > 0 ? `: ${snippet}` : ' (empty body)';
    throw new Error(`${url} returned HTTP ${String(status)} with a non-JSON body${detail}`);
  }
}

/**
 * Where a connector request is sent from (ADR-245). A `*_URL` host of this deployment (local
 * Ollama, an internal service) is the platform's own choice and keeps the ordinary client.
 * Any other base was typed into a connector or a provider definition: it is resolved, checked
 * and pinned. A connector's own base may be private on purpose, never cloud metadata;
 * `publicOnly` (a provider definition's base) admits public addresses alone.
 */
function send(url: URL, init: RequestInit, publicOnly: boolean): Promise<Response> {
  return !publicOnly && isPlatformChosenHost(url)
    ? fetch(url, init)
    : outboundTransport.pinned(url, init, {
        allowPrivate: !publicOnly,
        resolve: outboundResolution.resolve,
      });
}

// `async` on all three of these is load-bearing: `assertSafeRequestUrl` throws
// synchronously, and callers await the returned promise. Without it a refused
// URL would escape past every `try`/`catch` around the await.
export async function httpGet<T>(options: HttpRequestOptions): Promise<HttpResponse<T>> {
  const { url, headers, timeoutMs = DEFAULT_HTTP_TIMEOUT_MS, allowedHosts } = options;

  // Validated before anything else: the URL is caller-supplied and goes
  // straight to fetch. See assertSafeRequestUrl.
  const safeUrl = assertSafeRequestUrl(url, allowedHosts);

  logger.debug(`httpGet: requesting ${url} (timeout=${String(timeoutMs)}ms)`);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const startTime = Date.now();

  const init: RequestInit = {
    method: 'GET',
    headers,
    signal: controller.signal,
    // Nothing here streams, and a redirect would land on a host the check
    // above never saw. Refusing is louder than silently going elsewhere.
    redirect: 'error',
  };

  return send(safeUrl, init, options.publicOnly === true)
    .then(async (response) => {
      const data = parseJsonBody<T>(url, response.status, await response.text());
      const durationMs = Date.now() - startTime;
      logger.debug(
        `httpGet: completed ${url} status=${String(response.status)} durationMs=${String(durationMs)}`,
      );
      return {
        ok: response.ok,
        status: response.status,
        data,
      };
    })
    .finally(() => {
      clearTimeout(timeout);
    });
}

export async function httpGetText(options: HttpRequestOptions): Promise<HttpResponse<string>> {
  const { url, headers, timeoutMs = DEFAULT_HTTP_TIMEOUT_MS, allowedHosts } = options;

  // Validated before anything else: the URL is caller-supplied and goes
  // straight to fetch. See assertSafeRequestUrl.
  const safeUrl = assertSafeRequestUrl(url, allowedHosts);

  logger.debug(`httpGetText: requesting ${url} (timeout=${String(timeoutMs)}ms)`);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const startTime = Date.now();

  const init: RequestInit = {
    method: 'GET',
    headers,
    signal: controller.signal,
    // Nothing here streams, and a redirect would land on a host the check
    // above never saw. Refusing is louder than silently going elsewhere.
    redirect: 'error',
  };

  return send(safeUrl, init, options.publicOnly === true)
    .then(async (response) => {
      const data = await response.text();
      const durationMs = Date.now() - startTime;
      logger.debug(
        `httpGetText: completed ${url} status=${String(response.status)} durationMs=${String(durationMs)}`,
      );
      return {
        ok: response.ok,
        status: response.status,
        data,
      };
    })
    .finally(() => {
      clearTimeout(timeout);
    });
}

export async function httpPost<T>(options: HttpRequestOptions): Promise<HttpResponse<T>> {
  const { url, headers, body, timeoutMs = DEFAULT_HTTP_TIMEOUT_MS, allowedHosts } = options;

  // Validated before anything else: the URL is caller-supplied and goes
  // straight to fetch. See assertSafeRequestUrl.
  const safeUrl = assertSafeRequestUrl(url, allowedHosts);

  logger.debug(`httpPost: requesting ${url} (timeout=${String(timeoutMs)}ms)`);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const startTime = Date.now();

  const init: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: controller.signal,
    // Nothing here streams, and a redirect would land on a host the check
    // above never saw. Refusing is louder than silently going elsewhere.
    redirect: 'error',
  };

  return send(safeUrl, init, options.publicOnly === true)
    .then(async (response) => {
      const data = parseJsonBody<T>(url, response.status, await response.text());
      const durationMs = Date.now() - startTime;
      logger.debug(
        `httpPost: completed ${url} status=${String(response.status)} durationMs=${String(durationMs)}`,
      );
      return { ok: response.ok, status: response.status, data };
    })
    .finally(() => {
      clearTimeout(timeout);
    });
}
