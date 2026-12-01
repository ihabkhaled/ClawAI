import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import type { Duplex } from 'node:stream';

import type { PinnedGetOptions, PinnedGetResult } from './pinned-request.types';
import { REDIRECT_STATUSES } from './network-address.constants';

/**
 * Why a pinned GET produced nothing: 'TOO_LARGE', 'FAILED', or 'REDIRECT' with the `location` the
 * server named (never followed here: the caller decides whether that host is allowed).
 */
export class PinnedRequestError extends Error {
  constructor(
    readonly code: string,
    readonly location: string | null = null,
  ) {
    super(code);
  }
}

/** A DNS lookup that only ever answers with the pre-validated addresses. */
export function pinnedLookup(addresses: readonly string[]): LookupFunction {
  return (_hostname, options, callback) => {
    const entries = addresses.map((address) => ({ address, family: isIP(address) }));
    if (options.all) {
      callback(null, entries);
      return;
    }
    const first = entries[0];
    if (first) callback(null, first.address, first.family);
    else callback(new Error('NO_ADDRESS'), '', 0);
  };
}

function readCapped(response: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    response.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        response.destroy();
        reject(new PinnedRequestError('TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    response.on('end', () => resolve(Buffer.concat(chunks)));
    response.on('error', () => reject(new PinnedRequestError('FAILED')));
  });
}

/** Request options that send over an existing stream; no agent, so the stream is really used. */
function connectionOf(connection: Duplex): { createConnection: () => Duplex } {
  return { createConnection: () => connection };
}

/**
 * GET (or POST with `options.body`) over a connection pinned to `addresses` (already checked public), so a second DNS
 * answer can never redirect it (no rebinding). The Host header and TLS SNI stay the URL's
 * host, so certificates verify normally. Redirects are not followed: a 3xx with a Location fails
 * with code 'REDIRECT' (and the location), any other non-2xx with 'FAILED'.
 */
export function pinnedGet(
  url: URL,
  addresses: readonly string[],
  options: PinnedGetOptions,
): Promise<PinnedGetResult> {
  const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const req = send(
      url,
      {
        method: options.method ?? 'GET',
        lookup: pinnedLookup(addresses),
        // A fresh agent (ADR-245): the default one hands back a kept-alive socket for the same
        // host and port without calling `lookup`, and can route through an environment proxy.
        ...(options.connection === undefined ? { agent: false } : connectionOf(options.connection)),
        signal: AbortSignal.timeout(options.timeoutMs),
        headers: { accept: '*/*', ...options.headers },
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const declared = Number(response.headers['content-length'] ?? '0');
        if (status < 200 || status >= 300) {
          response.resume();
          const location = response.headers.location;
          const redirect = REDIRECT_STATUSES.has(status) && typeof location === 'string';
          reject(
            new PinnedRequestError(redirect ? 'REDIRECT' : 'FAILED', redirect ? location : null),
          );
          return;
        }
        if (declared > options.maxBytes) {
          response.destroy();
          reject(new PinnedRequestError('TOO_LARGE'));
          return;
        }
        const contentType =
          (response.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
        readCapped(response, options.maxBytes).then(
          (body) => resolve({ status, contentType, body }),
          reject,
        );
      },
    );
    req.on('error', (error) =>
      reject(error instanceof PinnedRequestError ? error : new PinnedRequestError('FAILED')),
    );
    req.end(options.body);
  });
}
