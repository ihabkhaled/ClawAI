import http from 'node:http';
import https from 'node:https';
import { pipeline, Readable, type Transform } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

import { unbracketHost } from '../network-address/network-address.utility';
import {
  PINNED_BODYLESS_STATUSES,
  PINNED_DEFAULT_HEADERS,
  PINNED_IDLE_TIMEOUT_MS,
} from './pinned-egress.constants';
import { PinnedEgressError } from './pinned-egress.error';
import { PinnedEgressErrorCode } from './pinned-egress-error-code.enum';
import { createPinnedLookup } from './pinned-lookup.utility';
import type { ApprovedAddress, PinnedExchange } from './pinned-egress.types';

/**
 * ONE request to already approved addresses, answered as a web `Response`. It follows nothing and
 * judges nothing: call it only with the result of `resolveApprovedAddresses` for this URL's host.
 * Application code uses `pinnedFetch`.
 *
 * `agent: false` is load-bearing. The default agent keeps sockets alive and hands one back for
 * the same host and port WITHOUT calling `lookup`, so a socket any other caller opened would
 * carry this request to an address nobody checked; and with `NODE_USE_ENV_PROXY` the default
 * agent sends the request to a proxy that resolves the name itself. A fresh agent does neither.
 */
export function sendPinnedRequest(
  url: URL,
  addresses: readonly ApprovedAddress[],
  exchange: PinnedExchange,
): Promise<Response> {
  const transport = url.protocol === 'https:' ? https : http;
  return new Promise<Response>((resolve, reject) => {
    const { signal } = exchange;
    signal?.throwIfAborted();
    const fail = (error: unknown): void => {
      reject(signal?.aborted === true ? signal.reason : error);
    };
    let answered: http.IncomingMessage | undefined;
    const request = transport.request(
      {
        agent: false,
        hostname: unbracketHost(url.hostname),
        port: url.port === '' ? undefined : Number.parseInt(url.port, 10),
        path: `${url.pathname}${url.search}`,
        method: exchange.method,
        headers: requestHeaders(exchange),
        lookup: createPinnedLookup(addresses),
      },
      (incoming) => {
        answered = incoming;
        try {
          resolve(toResponse(incoming, exchange.method));
        } catch (error: unknown) {
          incoming.destroy();
          fail(error);
        }
      },
    );
    request.on('error', fail);
    // An unasked protocol switch raises no response and no error: without this it never settles.
    request.on('upgrade', (_incoming, socket) => {
      socket.destroy();
      fail(badResponse('unasked protocol switch'));
    });
    bindDeadlines(request, () => answered, exchange);
    request.end(exchange.body ?? undefined);
  });
}

/**
 * The two ways a request ends early, applied to the BODY as much as to the wait for the answer:
 * the caller's signal (the read fails with its reason, as with `fetch`) and an idle socket, so a
 * caller that set no deadline never waits for ever.
 */
function bindDeadlines(
  request: http.ClientRequest,
  answered: () => http.IncomingMessage | undefined,
  exchange: PinnedExchange,
): void {
  const stop = (reason: Error): void => {
    answered()?.destroy(reason);
    request.destroy(reason);
  };
  request.setTimeout(exchange.idleTimeoutMs ?? PINNED_IDLE_TIMEOUT_MS, () => {
    stop(new PinnedEgressError(PinnedEgressErrorCode.TIMED_OUT, 'the connection went idle'));
  });
  const { signal } = exchange;
  if (signal === undefined) {
    return;
  }
  const abort = (): void => stop(signal.reason as Error);
  signal.addEventListener('abort', abort, { once: true });
  request.once('close', () => signal.removeEventListener('abort', abort));
}

/** `Host` always comes from the URL: a caller's header can never rename the destination. */
function requestHeaders(exchange: PinnedExchange): Record<string, string> {
  const headers: Record<string, string> = {
    ...PINNED_DEFAULT_HEADERS,
    ...Object.fromEntries(exchange.headers),
  };
  delete headers['host'];
  delete headers['content-length'];
  if (exchange.body !== null) {
    headers['content-length'] = String(exchange.body.length);
  }
  return headers;
}

function badResponse(message: string): PinnedEgressError {
  return new PinnedEgressError(PinnedEgressErrorCode.BAD_RESPONSE, message);
}

function decoderFor(encoding: string): Transform | null {
  switch (encoding) {
    case 'gzip':
    case 'x-gzip':
      return createGunzip();
    case 'deflate':
      return createInflate();
    case 'br':
      return createBrotliDecompress();
    default:
      return null;
  }
}

function responseHeaders(incoming: http.IncomingMessage): Headers {
  const headers = new Headers();
  for (const [name, values] of Object.entries(incoming.headersDistinct)) {
    for (const value of values ?? []) {
      headers.append(name, value);
    }
  }
  return headers;
}

function toResponse(incoming: http.IncomingMessage, method: string): Response {
  const status = incoming.statusCode ?? 0;
  if (status < 200 || status > 599) {
    throw badResponse(`unusable response status ${String(status)}`);
  }
  const headers = responseHeaders(incoming);
  if (PINNED_BODYLESS_STATUSES.has(status) || method === 'HEAD') {
    incoming.resume();
    return new Response(null, { status, headers });
  }
  const decoder = decoderFor((headers.get('content-encoding') ?? '').trim().toLowerCase());
  let source: Readable = incoming;
  if (decoder !== null) {
    headers.delete('content-encoding');
    headers.delete('content-length');
    // `pipeline`, not `pipe`: cancelling the decoded body must close the socket too. A failure
    // reaches the reader through the decoder, so the callback has nothing to add.
    source = pipeline(incoming, decoder, () => null);
  }
  return new Response(Readable.toWeb(source), { status, headers });
}
