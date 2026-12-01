import http from 'node:http';
import net, { type AddressInfo, type Socket } from 'node:net';
import { gzipSync } from 'node:zlib';

import { PinnedEgressErrorCode } from '../pinned-egress-error-code.enum';
import { startPinnedEgressProxy } from '../pinned-egress-proxy.utility';
import { pinnedFetch } from '../pinned-fetch.utility';
import { resolveApprovedAddresses } from '../resolve-approved-addresses.utility';
import type { PinnedEgressProxy, PinnedFetchOptions } from '../pinned-egress.types';

/**
 * Hostile or broken answers, and what is left open afterwards. Real loopback sockets; every
 * target is a raw TCP server so it can answer with what no well-behaved HTTP server would.
 */
const LOOPBACK = '127.0.0.1';
const local: PinnedFetchOptions = { allowPrivate: true, resolve: async () => [LOOPBACK] };
const SWITCHING = 'HTTP/1.1 101 Switching Protocols\r\nUpgrade: x\r\nConnection: Upgrade\r\n\r\n';

const servers: net.Server[] = [];
const proxies: PinnedEgressProxy[] = [];
const sockets = new Set<Socket>();

async function listen(server: net.Server): Promise<number> {
  servers.push(server);
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('error', () => socket.destroy());
    socket.once('close', () => sockets.delete(socket));
  });
  await new Promise<void>((done) => server.listen(0, LOOPBACK, done));
  return (server.address() as AddressInfo).port;
}

function raw(answer: string): Promise<number> {
  return listen(net.createServer((socket) => socket.once('data', () => socket.write(answer))));
}

async function proxy(delayMs = 0): Promise<PinnedEgressProxy> {
  const running = await startPinnedEgressProxy({
    allowPrivate: () => true,
    resolve: async () => {
      await pause(delayMs);
      return [LOOPBACK];
    },
  });
  proxies.push(running);
  return running;
}

function pause(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

/** A plain-HTTP request in the absolute form a proxy client sends. */
function viaProxy(running: PinnedEgressProxy, port: number): http.ClientRequest {
  const { hostname, port: proxyPort } = new URL(running.url);
  return http.request({
    agent: false,
    host: hostname,
    port: Number(proxyPort),
    path: `http://target.test:${String(port)}/`,
  });
}

function statusViaProxy(running: PinnedEgressProxy, port: number): Promise<number> {
  return new Promise((done, fail) => {
    const request = viaProxy(running, port);
    request.on('response', (response) => {
      response.resume();
      done(response.statusCode ?? 0);
    });
    request.on('error', fail);
    request.end();
  });
}

afterEach(async () => {
  await Promise.all(proxies.splice(0).map((running) => running.close()));
  for (const socket of sockets) {
    socket.destroy();
  }
  for (const server of servers.splice(0)) {
    server.close();
  }
});

describe('pinned egress proxy against a hostile site', () => {
  it('answers 502 to a status code it cannot relay, instead of crashing the process', async () => {
    const port = await raw('HTTP/1.1 099 Nope\r\nContent-Length: 0\r\n\r\n');
    const running = await proxy();

    await expect(statusViaProxy(running, port)).resolves.toBe(502);
    await expect(statusViaProxy(running, port)).resolves.toBe(502);
  });

  it('answers 502 to an unasked protocol switch, instead of hanging', async () => {
    const port = await raw(SWITCHING);

    await expect(statusViaProxy(await proxy(), port)).resolves.toBe(502);
  }, 5_000);

  it('opens nothing for a client that left while the name was being resolved', async () => {
    const port = await raw('');
    const running = await proxy(100);
    const request = viaProxy(running, port);
    request.on('error', () => null);
    request.end();
    await pause(30);
    request.destroy();
    await pause(300);

    expect(sockets.size).toBe(0);
  });

  it('leaves no upstream socket when it is closed while a tunnel is still opening', async () => {
    const port = await raw('');
    const running = await proxy(100);
    const { hostname, port: proxyPort } = new URL(running.url);
    const client = net.connect(Number(proxyPort), hostname, () => {
      client.write(`CONNECT target.test:${String(port)} HTTP/1.1\r\n\r\n`);
    });
    client.on('error', () => null);
    await pause(30);
    await running.close();
    await pause(300);

    expect(sockets.size).toBe(0);
  });
});

describe('pinned fetch resources and fetch parity', () => {
  it('rejects an unasked protocol switch instead of hanging', async () => {
    const port = await raw(SWITCHING);

    await expect(
      pinnedFetch(`http://target.test:${String(port)}/`, {}, local),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.BAD_RESPONSE });
  }, 5_000);

  it.each([['identity'], ['gzip']])(
    'closes the socket when a %s body is cancelled',
    async (encoding) => {
      const body = gzipSync('x'.repeat(1_000)).subarray(0, 12);
      const port = await listen(
        http.createServer((_request, reply) => {
          reply.writeHead(200, { 'content-encoding': encoding });
          reply.write(body);
        }),
      );
      const response = await pinnedFetch(`http://target.test:${String(port)}/`, {}, local);
      await response.body?.cancel();
      await pause(200);

      expect(sockets.size).toBe(0);
    },
  );

  it('fails a body read with the signal reason when the deadline passes mid-body', async () => {
    const port = await raw('HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\npartial');
    const response = await pinnedFetch(
      `http://target.test:${String(port)}/`,
      { signal: AbortSignal.timeout(200) },
      local,
    );

    await expect(response.text()).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it('never reads a cut-off body as a complete one', async () => {
    const port = await listen(
      net.createServer((socket) =>
        socket.once('data', () => socket.end('HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\nab')),
      ),
    );
    const response = await pinnedFetch(`http://target.test:${String(port)}/`, {}, local);

    await expect(response.text()).rejects.toThrow('aborted');
  });

  it.each([
    ['no answer', ''],
    ['a stalled body', 'HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\npartial'],
  ])(
    'gives up on %s when the caller set no deadline',
    async (_label, answer) => {
      const port = await raw(answer);
      const read = async (): Promise<string> => {
        const response = await pinnedFetch(
          `http://target.test:${String(port)}/`,
          {},
          { ...local, idleTimeoutMs: 200 },
        );
        return response.text();
      };

      await expect(read()).rejects.toMatchObject({ code: PinnedEgressErrorCode.TIMED_OUT });
    },
    5_000,
  );

  it('sends the User-Agent and Accept that fetch would, and lets the caller replace them', async () => {
    const seen: http.IncomingHttpHeaders[] = [];
    const port = await listen(
      http.createServer((request, reply) => {
        seen.push(request.headers);
        reply.end('ok');
      }),
    );
    const url = `http://target.test:${String(port)}/`;
    await (await pinnedFetch(url, {}, local)).text();
    await (
      await pinnedFetch(url, { headers: { 'User-Agent': 'mine', Accept: 'text/csv' } }, local)
    ).text();

    expect(seen[0]).toMatchObject({ 'user-agent': 'node', accept: '*/*' });
    expect(seen[1]).toMatchObject({ 'user-agent': 'mine', accept: 'text/csv' });
  });
});

describe('cloud credential endpoints on private addresses', () => {
  it.each(['169.254.170.2', '169.254.170.23', 'fd00:ec2::23', 'fd20:ce::254'])(
    'refuses %s even where private addresses are allowed',
    async (address) => {
      await expect(
        resolveApprovedAddresses('configured.example.com', {
          allowPrivate: true,
          resolve: async () => [address],
        }),
      ).rejects.toMatchObject({ code: PinnedEgressErrorCode.METADATA_ADDRESS });
    },
  );
});
