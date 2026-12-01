import http from 'node:http';
import net, { type AddressInfo } from 'node:net';

import { startPinnedEgressProxy } from '../pinned-egress-proxy.utility';
import type { AddressResolver, PinnedEgressProxy } from '../pinned-egress.types';

/** The proxy over real sockets: what a browser or impit would send it. DNS is a fake table. */
const INSIDE = '127.0.0.1';
const OTHER = '127.0.0.2';

let target: http.Server;
let other: http.Server;
let port = 0;
let proxy: PinnedEgressProxy;
const hits: string[] = [];
const resolve = vi.fn<AddressResolver>();

const NAMES: Record<string, string> = {
  'allowed.test': INSIDE,
  'public.example.com': INSIDE,
  'meta.test': '169.254.169.254',
};

function server(machine: string): http.Server {
  return http.createServer((request, reply) => {
    hits.push(`${machine} ${request.url ?? ''} ${String(request.headers['proxy-authorization'])}`);
    reply.writeHead(200, { 'content-type': 'text/plain' });
    reply.end(`served by ${machine}`);
  });
}

beforeAll(async () => {
  target = server(INSIDE);
  other = server(OTHER);
  await new Promise<void>((done) => target.listen(0, INSIDE, done));
  port = (target.address() as AddressInfo).port;
  await new Promise<void>((done) => other.listen(port, OTHER, done));
});

afterAll(() => {
  for (const entry of [target, other]) {
    entry.closeAllConnections();
    entry.close();
  }
});

beforeEach(async () => {
  hits.length = 0;
  resolve.mockReset();
  resolve.mockImplementation((host) => {
    const address = NAMES[host];
    return address === undefined
      ? Promise.reject(new Error('ENOTFOUND'))
      : Promise.resolve([address]);
  });
  proxy = await startPinnedEgressProxy({
    resolve,
    allowPrivate: (host) => host === 'allowed.test' || host === 'meta.test',
    connectTimeoutMs: 2_000,
  });
});

afterEach(async () => {
  await proxy.close();
});

/** Opens a CONNECT tunnel the way a browser does and, when granted, sends one GET through it. */
function connectThrough(authority: string): Promise<{ status: string; reply: string }> {
  const { hostname, port: proxyPort } = new URL(proxy.url);
  return new Promise((done, fail) => {
    const socket = net.connect(Number(proxyPort), hostname);
    let received = '';
    let tunnelled = false;
    socket.on('data', (chunk: Buffer) => {
      received += chunk.toString('utf8');
      if (!tunnelled && received.includes('\r\n\r\n') && received.startsWith('HTTP/1.1 200')) {
        tunnelled = true;
        received = '';
        socket.write(`GET /tunnel HTTP/1.1\r\nHost: ${authority}\r\nConnection: close\r\n\r\n`);
      }
    });
    socket.on('close', () => {
      const status = tunnelled ? '200' : (received.split(' ')[1] ?? 'closed');
      done({ status, reply: received });
    });
    socket.on('error', fail);
    socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`);
  });
}

function getThrough(url: string): Promise<{ status: number; body: string }> {
  const { hostname, port: proxyPort } = new URL(proxy.url);
  return new Promise((done, fail) => {
    const request = http.request(
      {
        hostname,
        port: Number(proxyPort),
        path: url,
        agent: false,
        headers: { host: new URL(url).host, 'proxy-authorization': 'Basic c2VjcmV0' },
      },
      (reply) => {
        let body = '';
        reply.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')));
        reply.on('end', () => done({ status: reply.statusCode ?? 0, body }));
      },
    );
    request.on('error', fail);
    request.end();
  });
}

describe('startPinnedEgressProxy', () => {
  it('listens on loopback only', () => {
    expect(new URL(proxy.url).hostname).toBe(INSIDE);
  });

  it('tunnels to the checked address, resolving once', async () => {
    resolve.mockResolvedValueOnce([INSIDE]).mockResolvedValue([OTHER]);

    const result = await connectThrough(`allowed.test:${String(port)}`);

    expect(result.reply).toContain(`served by ${INSIDE}`);
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it.each([
    'public.example.com',
    '127.0.0.1',
    '127.0.0.2',
    '[::1]',
    '[::ffff:127.0.0.1]',
    'localhost',
    'claw-redis',
    '169.254.169.254',
    'meta.test',
    'unknown.example.com',
  ])('refuses to tunnel to %s and opens nothing', async (host) => {
    const result = await connectThrough(`${host}:${String(port)}`);

    expect(result.status).toBe('403');
    expect(hits).toHaveLength(0);
  });

  it.each(['no-port', 'a:b', 'host:0', 'host:70000', ':80', '[::1'])(
    'refuses the malformed authority %s',
    async (authority) => {
      const result = await connectThrough(authority);

      expect(result.status).toBe('403');
      expect(hits).toHaveLength(0);
    },
  );

  it('forwards a plain request to the checked address and keeps its own headers out', async () => {
    const result = await getThrough(`http://allowed.test:${String(port)}/plain?x=1`);

    expect(result).toEqual({ status: 200, body: `served by ${INSIDE}` });
    expect(hits).toEqual([`${INSIDE} /plain?x=1 undefined`]);
  });

  it('refuses a plain request to a name that resolves inside', async () => {
    const result = await getThrough(`http://public.example.com:${String(port)}/plain`);

    expect(result.status).toBe(403);
    expect(hits).toHaveLength(0);
  });

  it.each(['/relative', 'https://allowed.test/x'])('refuses the request target %s', async (url) => {
    const { hostname, port: proxyPort } = new URL(proxy.url);
    const status = await new Promise<number>((done, fail) => {
      const request = http.request(
        { hostname, port: Number(proxyPort), path: url, agent: false },
        (reply) => {
          reply.resume();
          done(reply.statusCode ?? 0);
        },
      );
      request.on('error', fail);
      request.end();
    });

    expect(status).toBe(403);
    expect(hits).toHaveLength(0);
  });

  it('answers 502 when the approved address refuses the connection', async () => {
    const plain = await getThrough('http://allowed.test:1/x');
    const tunnel = await connectThrough('allowed.test:1');

    expect(plain.status).toBe(502);
    expect(tunnel.status).toBe('502');
  });

  it('drops open tunnels when it closes', async () => {
    const { hostname, port: proxyPort } = new URL(proxy.url);
    const socket = net.connect(Number(proxyPort), hostname);
    const closed = new Promise<void>((done) => socket.on('close', () => done()));
    socket.on('error', () => socket.destroy());
    await new Promise<void>((done) => {
      socket.once('data', () => done());
      socket.write(`CONNECT allowed.test:${String(port)} HTTP/1.1\r\n\r\n`);
    });

    await proxy.close();

    await expect(closed).resolves.toBeUndefined();
  });
});
