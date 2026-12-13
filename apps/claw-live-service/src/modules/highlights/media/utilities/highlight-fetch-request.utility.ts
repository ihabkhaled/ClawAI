// One HTTPS request to a vendor-link address, through the run's own egress guard (the loopback proxy
// `EgressProxyService.openRun` opens, which in the worker chains to `highlight-egress`): the same way the ADR-273
// playlist measure reaches a host. A CONNECT tunnel to port 443, TLS verified against the host name, HTTP/1.1,
// no redirect followed here, nothing logged. The caller reads the body and calls `release`.

import { request } from 'node:http';
import { connect } from 'node:tls';

import {
  openEgressTunnel,
  parseEgressUpstream,
} from '../../../sources/utilities/egress-upstream.utility';
import {
  HIGHLIGHT_FETCH_CONNECT_TIMEOUT_MS,
  HIGHLIGHT_FETCH_PORT,
  HIGHLIGHT_FETCH_USER_AGENT,
} from '../constants/highlight-fetch.constants';
import type { HighlightFetchResponse } from '../types/highlight-fetch.types';
import { highlightFetchStatedBytes } from './highlight-fetch-url.utility';

/** The response headers of `url`, or null when no connection or answer came (the caller reads why from its signal). */
export async function openHighlightFetch(
  proxyUrl: string,
  url: URL,
  signal: AbortSignal,
): Promise<HighlightFetchResponse | null> {
  const proxy = parseEgressUpstream(proxyUrl);
  if (proxy === null) return null;
  const tunnel = await openEgressTunnel(
    proxy,
    { host: url.hostname, port: HIGHLIGHT_FETCH_PORT },
    HIGHLIGHT_FETCH_CONNECT_TIMEOUT_MS,
  );
  const socket = tunnel.socket;
  if (socket === null) return null;
  // The certificate and the host name are checked by Node's defaults; nothing disables them.
  const secured = connect({ socket, servername: url.hostname });
  const release = (): void => {
    secured.destroy();
    socket.destroy();
  };
  return new Promise((resolve) => {
    const outgoing = request({
      createConnection: () => secured,
      path: `${url.pathname}${url.search}`,
      headers: {
        host: url.host,
        'user-agent': HIGHLIGHT_FETCH_USER_AGENT,
        accept: '*/*',
        'accept-encoding': 'identity',
        connection: 'close',
      },
      setHost: false,
      signal,
    });
    const fail = (): void => {
      release();
      resolve(null);
    };
    secured.on('error', fail);
    outgoing.on('error', fail);
    outgoing.on('response', (response) => {
      resolve({
        status: response.statusCode ?? 0,
        location: response.headers.location ?? null,
        contentLength: highlightFetchStatedBytes(response.headers['content-length']),
        body: response,
        release,
      });
    });
    outgoing.end();
  });
}
