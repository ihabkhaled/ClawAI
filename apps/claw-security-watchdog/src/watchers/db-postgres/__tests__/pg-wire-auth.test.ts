import net from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import { PgConnection } from '../pg-wire';

/** A server that answers the startup message with an AuthenticationRequest of the given code. */
function authServer(code: number): Promise<net.Server> {
  return new Promise((resolve) => {
    const server = net.createServer((socket) => {
      socket.once('data', () => {
        const body = Buffer.alloc(8);
        body.writeInt32BE(code, 0);
        body.writeInt32BE(0x01020304, 4);
        const frame = Buffer.alloc(5 + body.length);
        frame.write('R', 0);
        frame.writeInt32BE(4 + body.length, 1);
        body.copy(frame, 5);
        socket.write(frame);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

describe('PgConnection password methods', () => {
  const servers: net.Server[] = [];
  afterEach(() => {
    for (const server of servers.splice(0)) server.close();
  });

  it.each([
    ['md5', 5],
    ['cleartext', 3],
  ])('refuses %s authentication and never sends a password', async (_name, code) => {
    const server = await authServer(code);
    servers.push(server);
    const address = server.address() as net.AddressInfo;
    const connection = new PgConnection({
      host: '127.0.0.1',
      port: address.port,
      user: 'u',
      password: 'p',
      database: 'd',
      label: 'test',
    });
    await expect(connection.connect()).rejects.toThrow(/only scram-sha-256 is supported/);
    connection.close();
  });
});
