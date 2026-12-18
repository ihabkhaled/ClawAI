import { EventEmitter } from 'node:events';
import net from 'node:net';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { PgConnection } from '../pg-wire';

/** A socket that never connects: it only times out, then closes when destroyed (no 'error'). */
class NeverConnectingSocket extends EventEmitter {
  setTimeout(): this {
    return this;
  }
  write(): boolean {
    return true;
  }
  private destroyed = false;
  /** Like a real socket: 'close' fires once, on a later tick. */
  destroy(): this {
    if (!this.destroyed) {
      this.destroyed = true;
      setImmediate(() => this.emit('close'));
    }
    return this;
  }
}

describe('PgConnection connect timeout', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects when the connect times out, instead of hanging the watcher forever', async () => {
    const socket = new NeverConnectingSocket();
    vi.spyOn(net, 'createConnection').mockReturnValue(socket as unknown as net.Socket);
    const connection = new PgConnection({
      host: 'pg-unreachable',
      port: 5432,
      user: 'u',
      password: 'p',
      database: 'd',
      label: 'test',
    });

    const connecting = connection.connect();
    socket.emit('timeout');

    await expect(connecting).rejects.toThrow('postgres socket timeout');
  });

  it('rejects when the socket closes before it connects', async () => {
    const socket = new NeverConnectingSocket();
    vi.spyOn(net, 'createConnection').mockReturnValue(socket as unknown as net.Socket);
    const connection = new PgConnection({
      host: 'pg-gone',
      port: 5432,
      user: 'u',
      password: 'p',
      database: 'd',
      label: 'test',
    });

    const connecting = connection.connect();
    socket.emit('close');

    await expect(connecting).rejects.toThrow('postgres connection closed');
  });
});
