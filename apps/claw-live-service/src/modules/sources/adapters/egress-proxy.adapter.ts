import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { connect, isIP, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';

import { isIpLiteral, unbracketHost } from '../../../common/utilities/network-address.utility';
import {
  EGRESS_CONNECT_ESTABLISHED,
  EGRESS_MAX_ADDRESSES_TRIED,
  EGRESS_PROXY_HOST,
} from '../constants/egress.constants';
import { EgressRefusal } from '../enums/egress-refusal.enum';
import type {
  EgressDecision,
  EgressDestination,
  EgressDial,
  EgressProxyOptions,
  EgressProxySession,
  EgressProxyStats,
  EgressTarget,
} from '../types/egress.types';
import {
  endToEndHeaders,
  parseConnectTarget,
  parseForwardTarget,
} from '../utilities/egress-target.utility';
import { openEgressTunnel } from '../utilities/egress-upstream.utility';

/**
 * A forward proxy for the download tools, on loopback (the `highlight-egress` container runs the
 * same class on its own port, and the worker's loopback proxy chains to it). For every CONNECT and every plain request it
 * resolves the name itself, refuses the whole request when ANY answer is inside our network or a
 * reserved range, and connects to an address it checked (the socket is given the IP, never the name,
 * so a second DNS answer cannot move it). It follows no redirect: the tool follows it and asks
 * again, so every hop is checked. It logs nothing and keeps no destination.
 *
 * It controls only clients that use it. A process that opens its own socket is not stopped here.
 */
export class EgressProxy implements EgressProxySession {
  private readonly server: Server;
  private readonly sockets = new Set<Duplex>();
  private down = 0n;
  private up = 0n;
  private overflowed = false;
  private closed = false;
  private address = '';
  private readonly refused = new Map<EgressRefusal, number>();

  private constructor(private readonly options: EgressProxyOptions) {
    this.server = createServer((incoming, response) => {
      void this.forward(incoming, response).catch(() => incoming.socket.destroy());
    });
    this.server.maxConnections = options.maxConnections;
    this.server.on('connection', (socket: Socket) => this.track(socket));
    this.server.on('connect', (incoming: IncomingMessage, client: Duplex, head: Buffer) => {
      void this.tunnel(incoming, client, head).catch(() => client.destroy());
    });
    // A plain-HTTP upgrade (a ws:// socket) has no reason to exist here.
    this.server.on('upgrade', (_incoming: IncomingMessage, client: Duplex) => client.destroy());
    this.server.on('clientError', (_error: Error, client: Duplex) => client.destroy());
  }

  static start(options: EgressProxyOptions): Promise<EgressProxy> {
    const proxy = new EgressProxy(options);
    const { host, port } = options.listen ?? { host: EGRESS_PROXY_HOST, port: 0 };
    return new Promise((resolve, reject) => {
      proxy.server.once('error', reject);
      proxy.server.listen(port, host, () => {
        const bound = proxy.server.address();
        if (bound === null || typeof bound === 'string') {
          reject(new Error('EGRESS_PROXY_NOT_BOUND'));
          return;
        }
        proxy.address = `http://${host}:${String(bound.port)}`;
        // A per-run proxy never keeps the process alive by itself; a listening gate does.
        if (options.listen === undefined) proxy.server.unref();
        resolve(proxy);
      });
    });
  }

  get url(): string {
    return this.address;
  }

  stats(): EgressProxyStats {
    return {
      bytesDown: this.down,
      bytesUp: this.up,
      refused: {
        [EgressRefusal.MALFORMED]: this.refusals(EgressRefusal.MALFORMED),
        [EgressRefusal.PORT]: this.refusals(EgressRefusal.PORT),
        [EgressRefusal.INTERNAL]: this.refusals(EgressRefusal.INTERNAL),
        [EgressRefusal.UNRESOLVED]: this.refusals(EgressRefusal.UNRESOLVED),
      },
      overflowed: this.overflowed,
    };
  }

  close(): Promise<void> {
    if (this.closed) return Promise.resolve();
    this.closed = true;
    return new Promise((resolve) => {
      this.server.close(() => resolve());
      this.destroyAll();
    });
  }

  private refusals(refusal: EgressRefusal): number {
    return this.refused.get(refusal) ?? 0;
  }

  private destroyAll(): void {
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
  }

  private track(socket: Duplex): void {
    if (this.sockets.has(socket)) return;
    this.sockets.add(socket);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => this.sockets.delete(socket));
  }

  /** The checked addresses of a destination, or why there are none. */
  private async decide(target: EgressTarget): Promise<EgressDecision> {
    if (!this.options.allowedPorts.has(target.port)) return this.refuse(EgressRefusal.PORT);
    if (this.options.upstream !== undefined) return this.decideForUpstream(target);
    const addresses =
      isIP(target.host) === 0
        ? await this.options.resolve(target.host).catch(() => [])
        : [target.host];
    if (addresses.length === 0) return this.refuse(EgressRefusal.UNRESOLVED);
    // One inside answer refuses the name: a mixed answer is how a rebinding name looks.
    if (!addresses.every((address) => this.options.isAllowed(address))) {
      return this.refuse(EgressRefusal.INTERNAL);
    }
    // IPv4 first: the containers usually have no IPv6 route.
    const ordered = [...addresses].sort((first, second) => isIP(first) - isIP(second));
    return {
      destination: { addresses: ordered.slice(0, EGRESS_MAX_ADDRESSES_TRIED), port: target.port },
      refusal: null,
    };
  }

  /**
   * Behind an upstream proxy this process cannot resolve public names. A name is passed on as it
   * is (the upstream resolves and judges it); an IP literal is still judged here.
   */
  private decideForUpstream(target: EgressTarget): EgressDecision {
    return isIpLiteral(target.host) && !this.options.isAllowed(target.host)
      ? this.refuse(EgressRefusal.INTERNAL)
      : { destination: { addresses: [target.host], port: target.port }, refusal: null };
  }

  private refuse(refusal: EgressRefusal): { destination: null; refusal: EgressRefusal } {
    this.refused.set(refusal, this.refusals(refusal) + 1);
    return { destination: null, refusal };
  }

  /** A socket to the first checked address that answers, or to the destination via the upstream. */
  private async dial(destination: EgressDestination): Promise<EgressDial> {
    for (const address of destination.addresses) {
      if (this.closed || this.overflowed) break;
      if (this.options.upstream !== undefined) return this.dialUpstream(address, destination.port);
      const socket = await this.attempt(address, destination.port);
      if (socket !== null) return { socket, refusal: null };
    }
    return { socket: null, refusal: null };
  }

  /** The upstream's 403 is its refusal of an inside destination, and is counted as one here. */
  private async dialUpstream(host: string, port: number): Promise<EgressDial> {
    const { upstream, connectTimeoutMs } = this.options;
    if (upstream === undefined) return { socket: null, refusal: null };
    const tunnel = await openEgressTunnel(upstream, { host, port }, connectTimeoutMs);
    if (tunnel.socket !== null) {
      this.track(tunnel.socket);
      return { socket: tunnel.socket, refusal: null };
    }
    if (tunnel.status !== 403) return { socket: null, refusal: null };
    this.refuse(EgressRefusal.INTERNAL);
    return { socket: null, refusal: EgressRefusal.INTERNAL };
  }

  private attempt(address: string, port: number): Promise<Socket | null> {
    return new Promise((resolve) => {
      const socket = connect({ host: address, port });
      this.track(socket);
      const timer = setTimeout(() => socket.destroy(), this.options.connectTimeoutMs);
      const failed = (): void => {
        clearTimeout(timer);
        resolve(null);
      };
      socket.once('close', failed);
      socket.once('connect', () => {
        clearTimeout(timer);
        socket.removeListener('close', failed);
        resolve(socket);
      });
    });
  }

  private async tunnel(incoming: IncomingMessage, client: Duplex, head: Buffer): Promise<void> {
    this.track(client);
    const target = parseConnectTarget(incoming.url ?? '');
    const decision =
      target === null ? this.refuse(EgressRefusal.MALFORMED) : await this.decide(target);
    if (decision.destination === null) {
      this.reply(client, decision.refusal === EgressRefusal.UNRESOLVED ? 502 : 403);
      return;
    }
    const { socket: upstream, refusal } = await this.dial(decision.destination);
    if (upstream === null || client.destroyed) {
      upstream?.destroy();
      this.reply(client, refusal === null ? 502 : 403);
      return;
    }
    this.splice(client, upstream, head);
  }

  /** Joins the two ends of a tunnel and counts what passes. */
  private splice(client: Duplex, upstream: Socket, head: Buffer): void {
    upstream.setTimeout(this.options.idleTimeoutMs, () => {
      upstream.destroy();
      client.destroy();
    });
    upstream.once('close', () => client.end());
    client.once('close', () => upstream.destroy());
    client.write(EGRESS_CONNECT_ESTABLISHED);
    if (head.length > 0) {
      this.up += BigInt(head.length);
      upstream.write(head);
    }
    client.on('data', (chunk: Buffer) => {
      this.up += BigInt(chunk.length);
    });
    upstream.on('data', (chunk: Buffer) => this.count(chunk.length));
    client.pipe(upstream);
    upstream.pipe(client);
  }

  private reply(client: Duplex, status: number): void {
    if (client.destroyed) return;
    const reason = status === 403 ? 'Forbidden' : 'Bad Gateway';
    client.end(`HTTP/1.1 ${String(status)} ${reason}\r\nConnection: close\r\n\r\n`);
  }

  private async forward(incoming: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = parseForwardTarget(incoming.url ?? '');
    const decision =
      url === null
        ? this.refuse(EgressRefusal.MALFORMED)
        : await this.decide({
            host: unbracketHost(url.hostname),
            port: Number(url.port === '' ? '80' : url.port),
          });
    if (url === null || decision.destination === null) {
      const status = decision.refusal === EgressRefusal.UNRESOLVED ? 502 : 403;
      response.writeHead(status, { connection: 'close' }).end();
      return;
    }
    const { socket, refusal } = await this.dial(decision.destination);
    if (socket === null) {
      response.writeHead(refusal === null ? 502 : 403, { connection: 'close' }).end();
      return;
    }
    this.relay(url, socket, incoming, response);
  }

  /** Sends one request over the already checked socket and streams the answer back. */
  private relay(
    url: URL,
    socket: Socket,
    incoming: IncomingMessage,
    response: ServerResponse,
  ): void {
    const outgoing = httpRequest({
      createConnection: () => socket,
      method: incoming.method,
      path: `${url.pathname}${url.search}`,
      headers: {
        ...endToEndHeaders(incoming.headers),
        host: this.hostHeader(url, incoming),
        connection: 'close',
      },
      setHost: false,
    });
    socket.setTimeout(this.options.idleTimeoutMs, () => socket.destroy());
    outgoing.on('response', (answer) => {
      response.writeHead(answer.statusCode ?? 502, endToEndHeaders(answer.headers));
      answer.on('data', (chunk: Buffer) => this.count(chunk.length));
      answer.on('error', () => response.destroy());
      answer.pipe(response);
    });
    outgoing.on('error', () => {
      if (!response.headersSent) response.writeHead(502, { connection: 'close' });
      response.end();
    });
    response.on('close', () => socket.destroy());
    incoming.on('data', (chunk: Buffer) => {
      this.up += BigInt(chunk.length);
    });
    incoming.pipe(outgoing);
  }

  /** The URL's host, whatever the client sent; see `keepClientHostForAddress` for the exception. */
  private hostHeader(url: URL, incoming: IncomingMessage): string {
    const named = incoming.headers.host;
    const keep =
      this.options.keepClientHostForAddress === true && isIpLiteral(unbracketHost(url.hostname));
    return keep && named !== undefined ? named : url.host;
  }

  private count(bytes: number): void {
    this.down += BigInt(bytes);
    const cap = this.options.maxDownstreamBytes;
    if (cap === null || this.overflowed || this.down <= cap) return;
    this.overflowed = true;
    this.destroyAll();
    this.options.onOverflow?.();
  }
}
