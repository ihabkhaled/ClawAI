import http, { type IncomingHttpHeaders } from 'node:http';
import net, { type AddressInfo, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';

import { unbracketHost } from '../network-address/network-address.utility';
import {
  PINNED_PROXY_CONNECT_TIMEOUT_MS,
  PINNED_PROXY_HOP_HEADERS,
  PINNED_PROXY_HOST,
  PINNED_PROXY_IDLE_TIMEOUT_MS,
  PINNED_PROXY_MAX_HEADER_BYTES,
} from './pinned-egress.constants';
import { createPinnedLookup } from './pinned-lookup.utility';
import { resolveApprovedAddresses } from './resolve-approved-addresses.utility';
import type {
  ApprovedAddress,
  PinnedEgressProxy,
  PinnedEgressProxyOptions,
  ProxyDestination,
} from './pinned-egress.types';

/**
 * A forward proxy on loopback for clients that resolve names themselves and offer no lookup hook:
 * a headless browser, an impersonating HTTP client. Pointed at it, EVERY connection they make
 * (each redirect hop, subresource and WebSocket included) is resolved and judged here and opened
 * to a checked address. TLS is not touched: a `CONNECT` is a byte tunnel, so the client's own
 * handshake, certificate check and fingerprint reach the site.
 *
 * It listens on 127.0.0.1 only. A client that opens its own socket instead of using its proxy
 * setting is not covered: that needs a network boundary.
 */
export function startPinnedEgressProxy(
  options: PinnedEgressProxyOptions = {},
): Promise<PinnedEgressProxy> {
  const sockets = new Set<Duplex>();
  const server = http.createServer(
    { maxHeaderSize: PINNED_PROXY_MAX_HEADER_BYTES },
    (request, reply) => {
      // Nothing a site or a client sends may become an unhandled rejection.
      forward(request, reply, options).catch(() => reply.destroy());
    },
  );
  server.on('connection', (socket) => track(sockets, socket));
  server.on('connect', (request: http.IncomingMessage, client: Duplex, head: Buffer) => {
    tunnel(request.url ?? '', client, head, options, sockets).catch(() => client.destroy());
  });
  // A protocol upgrade without CONNECT is not something a configured client sends: refused.
  server.on('upgrade', (_request, socket) => socket.destroy());
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, PINNED_PROXY_HOST, () => {
      server.unref();
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://${PINNED_PROXY_HOST}:${String(port)}`,
        close: () => close(server, sockets),
      });
    });
  });
}

function track(sockets: Set<Duplex>, socket: Duplex): void {
  sockets.add(socket);
  socket.once('close', () => sockets.delete(socket));
}

function close(server: http.Server, sockets: Set<Duplex>): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
    for (const socket of sockets) {
      socket.destroy();
    }
  });
}

/** `host:port` of a CONNECT line, or null when it is not exactly that. */
function parseAuthority(authority: string): ProxyDestination | null {
  const separator = authority.lastIndexOf(':');
  const host = authority.slice(0, separator);
  const port = Number(authority.slice(separator + 1));
  if (separator <= 0 || !Number.isInteger(port) || port < 1 || port > 65_535) {
    return null;
  }
  try {
    const parsed = new URL(`http://${host}/`);
    const plain = parsed.username === '' && parsed.port === '' && parsed.pathname === '/';
    return plain ? { hostname: unbracketHost(parsed.hostname), port } : null;
  } catch {
    return null;
  }
}

function approve(hostname: string, options: PinnedEgressProxyOptions): Promise<ApprovedAddress[]> {
  return resolveApprovedAddresses(hostname, {
    allowPrivate: options.allowPrivate?.(hostname) ?? false,
    resolve: options.resolve,
    dnsTimeoutMs: options.dnsTimeoutMs,
  });
}

function connectTo(
  destination: ProxyDestination,
  addresses: readonly ApprovedAddress[],
  timeoutMs: number,
): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const literal = net.isIP(destination.hostname) !== 0;
    const socket = net.connect({
      host: literal ? (addresses[0]?.address ?? '') : destination.hostname,
      port: destination.port,
      lookup: createPinnedLookup(addresses),
    });
    const timer = setTimeout(() => socket.destroy(new Error('connect timeout')), timeoutMs);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function refuse(client: Duplex, status: string): void {
  client.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

async function tunnel(
  authority: string,
  client: Duplex,
  head: Buffer,
  options: PinnedEgressProxyOptions,
  sockets: Set<Duplex>,
): Promise<void> {
  client.on('error', () => client.destroy());
  const destination = parseAuthority(authority);
  const addresses =
    destination === null ? null : await approve(destination.hostname, options).catch(() => null);
  if (destination === null || addresses === null) {
    refuse(client, '403 Forbidden');
    return;
  }
  const timeoutMs = options.connectTimeoutMs ?? PINNED_PROXY_CONNECT_TIMEOUT_MS;
  const upstream = await connectTo(destination, addresses, timeoutMs).catch(() => null);
  if (upstream === null) {
    refuse(client, '502 Bad Gateway');
    return;
  }
  // The client (or `close()`) may have gone while we resolved and connected: its `close` event
  // has already fired, so nothing below would ever release this socket.
  if (client.destroyed) {
    upstream.destroy();
    return;
  }
  track(sockets, upstream);
  upstream.setTimeout(PINNED_PROXY_IDLE_TIMEOUT_MS, () => upstream.destroy());
  upstream.on('error', () => client.destroy());
  upstream.once('close', () => client.destroy());
  client.once('close', () => upstream.destroy());
  client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
  upstream.write(head);
  upstream.pipe(client);
  client.pipe(upstream);
}

function endToEndHeaders(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => !PINNED_PROXY_HOP_HEADERS.has(name)),
  );
}

/** The absolute-form target of a plain-HTTP proxy request, or null. */
function plainTarget(raw: string): URL | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' && url.username === '' && url.password === '' ? url : null;
  } catch {
    return null;
  }
}

function answer(reply: http.ServerResponse, status: number): void {
  if (reply.headersSent) {
    reply.destroy();
    return;
  }
  reply.writeHead(status, { connection: 'close', 'content-length': '0' });
  reply.end();
}

/**
 * Passes the site's answer on. The site chose the status and headers, and `writeHead` throws on
 * ones it cannot send (a status below 100): thrown from this callback that ends the process.
 */
function relay(incoming: http.IncomingMessage, reply: http.ServerResponse): void {
  try {
    reply.writeHead(incoming.statusCode ?? 502, endToEndHeaders(incoming.headers));
  } catch {
    incoming.destroy();
    answer(reply, 502);
    return;
  }
  incoming.pipe(reply);
  incoming.on('error', () => reply.destroy());
}

async function forward(
  request: http.IncomingMessage,
  reply: http.ServerResponse,
  options: PinnedEgressProxyOptions,
): Promise<void> {
  const url = plainTarget(request.url ?? '');
  const hostname = url === null ? '' : unbracketHost(url.hostname);
  const addresses = url === null ? null : await approve(hostname, options).catch(() => null);
  if (url === null || addresses === null) {
    answer(reply, 403);
    return;
  }
  // Gone while the name was resolving: open nothing for it.
  if (request.socket.destroyed) {
    return;
  }
  const upstream = http.request(
    {
      agent: false,
      hostname,
      port: url.port === '' ? 80 : Number(url.port),
      path: `${url.pathname}${url.search}`,
      method: request.method,
      headers: { ...endToEndHeaders(request.headers), host: url.host },
      lookup: createPinnedLookup(addresses),
    },
    (incoming) => relay(incoming, reply),
  );
  upstream.setTimeout(PINNED_PROXY_IDLE_TIMEOUT_MS, () => upstream.destroy(new Error('idle')));
  upstream.on('error', () => answer(reply, 502));
  // A site that switches protocols unasked gets no response event: close it and say so.
  upstream.on('upgrade', (_incoming, socket) => {
    socket.destroy();
    answer(reply, 502);
  });
  reply.on('close', () => upstream.destroy());
  request.pipe(upstream);
}
