// The highlight worker's one route to its database (ADR-237): bytes to one fixed target, nothing
// else. Real sockets.

import { connect, createServer, type Server, type Socket } from 'node:net';

import { HighlightDbRelay } from '../adapters/highlight-db-relay.adapter';
import {
  HIGHLIGHT_DB_RELAY_MAX_CONNECTIONS,
  HIGHLIGHT_DB_RELAY_TARGET_HOST,
  HIGHLIGHT_DB_RELAY_TARGET_PORT,
} from '../constants/highlight-db-relay.constants';

const LOOPBACK = '127.0.0.1';

describe('HighlightDbRelay', () => {
  let target: Server;
  let targetPort = 0;
  let relay: HighlightDbRelay;
  const served: Socket[] = [];
  const clients: Socket[] = [];

  const client = (): Socket => {
    const socket = connect({ host: LOOPBACK, port: relay.port });
    socket.on('error', () => socket.destroy());
    clients.push(socket);
    return socket;
  };
  const closed = (socket: Socket): Promise<void> =>
    new Promise((done) => socket.once('close', () => done()));

  beforeAll(async () => {
    target = createServer((socket) => {
      served.push(socket);
      socket.on('error', () => socket.destroy());
      socket.on('data', (chunk) => socket.write(`db:${String(chunk)}`));
    });
    await new Promise<void>((done) => target.listen(0, LOOPBACK, () => done()));
    targetPort = (target.address() as { port: number }).port;
    relay = await HighlightDbRelay.start({
      listen: { host: LOOPBACK, port: 0 },
      target: { host: LOOPBACK, port: targetPort },
    });
  });

  afterAll(async () => {
    for (const socket of clients) socket.destroy();
    await relay.close();
    target.close();
  });

  it('is aimed at pg-live and its Postgres port, as a constant', () => {
    expect(HIGHLIGHT_DB_RELAY_TARGET_HOST).toBe('pg-live');
    expect(HIGHLIGHT_DB_RELAY_TARGET_PORT).toBe(5432);
  });

  it('copies bytes both ways without changing them', async () => {
    const socket = client();
    const reply = new Promise<string>((done) =>
      socket.once('data', (chunk) => done(String(chunk))),
    );
    // What looks like a proxy request is just bytes for the database.
    socket.write('CONNECT claw-redis:6379');
    expect(await reply).toBe('db:CONNECT claw-redis:6379');
  });

  it('closes the other end when either one goes', async () => {
    const socket = client();
    const reply = new Promise<void>((done) => socket.once('data', () => done()));
    socket.write('x');
    await reply;
    const gone = closed(socket);
    served.at(-1)?.destroy();
    await gone;
    expect(socket.destroyed).toBe(true);
  });

  it('drops the client when the database cannot be reached', async () => {
    const dead = await HighlightDbRelay.start({
      listen: { host: LOOPBACK, port: 0 },
      target: { host: LOOPBACK, port: 1 },
    });
    const socket = connect({ host: LOOPBACK, port: dead.port });
    socket.on('error', () => socket.destroy());
    await closed(socket);
    await dead.close();
  });

  it('keeps a bounded number of connections', () => {
    expect(HIGHLIGHT_DB_RELAY_MAX_CONNECTIONS).toBeLessThanOrEqual(64);
  });
});
