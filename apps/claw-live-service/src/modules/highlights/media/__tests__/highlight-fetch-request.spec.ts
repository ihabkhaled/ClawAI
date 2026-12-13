// The request of a vendor-link download: a CONNECT tunnel to port 443 through the guard, then TLS with the host name,
// then HTTP/1.1. TLS itself is Node's (certificate and name checks are its defaults); here the handshake is replaced
// by the tunnel socket so a local plain server can stand in for the vendor.

import { createServer, type Server } from 'node:http';
import { type AddressInfo, connect as netConnect, type Socket } from 'node:net';
import { connect as tlsConnect } from 'node:tls';

import { openHighlightFetch } from '../utilities/highlight-fetch-request.utility';
import {
  highlightFetchStatedBytes,
  highlightFetchTarget,
  isHighlightFetchHost,
} from '../utilities/highlight-fetch-url.utility';

vi.mock('node:tls', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  connect: vi.fn((options: { socket: Socket }) => options.socket),
}));

let target: Server;
let proxy: Server;
let proxyStatus = 200;
const asked: string[] = [];
const sockets = new Set<Socket>();

function listen(server: Server): Promise<number> {
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
  });
}

let proxyUrl = '';

beforeAll(async () => {
  target = createServer((incoming, outgoing) => {
    asked.push(
      `${incoming.method ?? ''} ${incoming.url ?? ''} host=${incoming.headers.host ?? ''}`,
    );
    if (incoming.url === '/moved') {
      outgoing.writeHead(302, { location: '/there' });
      outgoing.end();
      return;
    }
    outgoing.writeHead(200, { 'content-length': '5' });
    outgoing.end('hello');
  });
  const targetPort = await listen(target);
  proxy = createServer();
  proxy.on('connect', (incoming, client: Socket) => {
    asked.push(`CONNECT ${incoming.url ?? ''}`);
    if (proxyStatus !== 200) {
      client.end(`HTTP/1.1 ${String(proxyStatus)} No\r\n\r\n`);
      return;
    }
    const upstream = netConnect(targetPort, '127.0.0.1', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on('error', () => client.destroy());
  });
  proxyUrl = `http://127.0.0.1:${String(await listen(proxy))}`;
});
afterAll(async () => {
  for (const socket of sockets) socket.destroy();
  await Promise.all([target, proxy].map((server) => new Promise((done) => server.close(done))));
});
beforeEach(() => {
  asked.length = 0;
  proxyStatus = 200;
  vi.mocked(tlsConnect).mockClear();
});

const read = (stream: AsyncIterable<Buffer>): Promise<string> =>
  (async () => {
    let text = '';
    for await (const chunk of stream) text += chunk.toString('utf8');
    return text;
  })();

describe('openHighlightFetch', () => {
  it('tunnels to the host on 443, speaks TLS to the name, and reads the answer', async () => {
    const url = new URL('https://syrax.fastsaver.io/dl/a.mp4?sig=1');
    const response = await openHighlightFetch(proxyUrl, url, new AbortController().signal);
    expect(response).toMatchObject({ status: 200, location: null, contentLength: 5n });
    expect(await read(response?.body as never)).toBe('hello');
    response?.release();
    expect(asked).toEqual([
      'CONNECT syrax.fastsaver.io:443',
      'GET /dl/a.mp4?sig=1 host=syrax.fastsaver.io',
    ]);
    expect(tlsConnect).toHaveBeenCalledWith(
      expect.objectContaining({ servername: 'syrax.fastsaver.io' }),
    );
  });

  it('hands a redirect back instead of following it', async () => {
    const response = await openHighlightFetch(
      proxyUrl,
      new URL('https://syrax.fastsaver.io/moved'),
      new AbortController().signal,
    );
    expect(response).toMatchObject({ status: 302, location: '/there' });
    response?.release();
  });

  it('is null when the guard refuses the destination', async () => {
    proxyStatus = 403;
    const response = await openHighlightFetch(
      proxyUrl,
      new URL('https://syrax.fastsaver.io/a'),
      new AbortController().signal,
    );
    expect(response).toBeNull();
  });

  it('is null for a guard address that is not a plain http proxy, or does not answer', async () => {
    const signal = new AbortController().signal;
    const url = new URL('https://syrax.fastsaver.io/a');
    expect(await openHighlightFetch('not a url', url, signal)).toBeNull();
    expect(await openHighlightFetch('http://127.0.0.1:1', url, signal)).toBeNull();
  });

  it('is null when the caller has already aborted', async () => {
    const response = await openHighlightFetch(
      proxyUrl,
      new URL('https://syrax.fastsaver.io/a'),
      AbortSignal.abort(),
    );
    expect(response).toBeNull();
  });
});

describe('the vendor address rules', () => {
  it('knows the vendor domain and its subdomains, and nothing that merely ends alike', () => {
    expect(isHighlightFetchHost('fastsaver.io')).toBe(true);
    expect(isHighlightFetchHost('SYRAX.FASTSAVER.IO')).toBe(true);
    expect(isHighlightFetchHost('a.b.fastsaver.io')).toBe(true);
    expect(isHighlightFetchHost('notfastsaver.io')).toBe(false);
    expect(isHighlightFetchHost('fastsaver.io.evil.com')).toBe(false);
    expect(isHighlightFetchHost('googlevideo.com')).toBe(false);
  });

  it('accepts an https address on the default port (a stated 443 too) and resolves a relative one', () => {
    expect(highlightFetchTarget('https://syrax.fastsaver.io:443/a')?.href).toBe(
      'https://syrax.fastsaver.io/a',
    );
    const base = new URL('https://syrax.fastsaver.io/dl/a.mp4');
    expect(highlightFetchTarget('/b?x=1', base)?.href).toBe('https://syrax.fastsaver.io/b?x=1');
    expect(highlightFetchTarget('//other.fastsaver.io/c', base)?.href).toBe(
      'https://other.fastsaver.io/c',
    );
  });

  it('refuses everything else', () => {
    expect(highlightFetchTarget('/relative')).toBeNull();
    expect(highlightFetchTarget('https://[::1]/a')).toBeNull();
    expect(highlightFetchTarget(`https://syrax.fastsaver.io/${'a'.repeat(3000)}`)).toBeNull();
    expect(highlightFetchTarget('ftp://syrax.fastsaver.io/a')).toBeNull();
  });

  it('reads a stated size only when it is plain digits', () => {
    expect(highlightFetchStatedBytes('123')).toBe(123n);
    expect(highlightFetchStatedBytes(undefined)).toBeNull();
    for (const bad of ['-1', '1e3', '0x10', '', ' 5', '1'.repeat(20)]) {
      expect(highlightFetchStatedBytes(bad)).toBeNull();
    }
  });
});
