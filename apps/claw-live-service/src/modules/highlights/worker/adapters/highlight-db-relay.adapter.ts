import { connect, createServer, type Server, type Socket } from 'node:net';

import {
  HIGHLIGHT_DB_RELAY_CONNECT_TIMEOUT_MS,
  HIGHLIGHT_DB_RELAY_KEEP_ALIVE_MS,
  HIGHLIGHT_DB_RELAY_MAX_CONNECTIONS,
} from '../constants/highlight-db-relay.constants';
import type { HighlightDbRelayOptions } from '../types/highlight-db-relay.types';

/**
 * Copies bytes between a client and ONE fixed target. It reads nothing, holds no credential and
 * logs nothing: Postgres still authenticates every connection end to end.
 */
export class HighlightDbRelay {
  private readonly server: Server;
  private readonly sockets = new Set<Socket>();

  private constructor(private readonly options: HighlightDbRelayOptions) {
    this.server = createServer((client) => this.join(client));
    this.server.maxConnections = HIGHLIGHT_DB_RELAY_MAX_CONNECTIONS;
  }

  static start(options: HighlightDbRelayOptions): Promise<HighlightDbRelay> {
    const relay = new HighlightDbRelay(options);
    return new Promise((resolve, reject) => {
      relay.server.once('error', reject);
      relay.server.listen(options.listen.port, options.listen.host, () => resolve(relay));
    });
  }

  /** The bound port (tests listen on an ephemeral one). */
  get port(): number {
    const bound = this.server.address();
    return bound === null || typeof bound === 'string' ? 0 : bound.port;
  }

  close(): Promise<void> {
    return new Promise((resolve) => {
      this.server.close(() => resolve());
      for (const socket of this.sockets) socket.destroy();
    });
  }

  private join(client: Socket): void {
    const target = connect({ host: this.options.target.host, port: this.options.target.port });
    this.track(client, target);
    this.track(target, client);
    const timer = setTimeout(() => target.destroy(), HIGHLIGHT_DB_RELAY_CONNECT_TIMEOUT_MS);
    target.once('connect', () => clearTimeout(timer));
    target.once('close', () => clearTimeout(timer));
    client.pipe(target);
    target.pipe(client);
  }

  /** When one end goes, so does the other. */
  private track(socket: Socket, peer: Socket): void {
    this.sockets.add(socket);
    socket.setKeepAlive(true, HIGHLIGHT_DB_RELAY_KEEP_ALIVE_MS);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => {
      this.sockets.delete(socket);
      peer.destroy();
    });
  }
}
