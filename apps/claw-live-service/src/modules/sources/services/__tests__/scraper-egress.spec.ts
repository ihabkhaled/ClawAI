// The scraper sidecars' way out (TD-047): the DNS relay and the one Host header rule the shared
// egress proxy has for them. Real sockets. The container-level proof is
// scripts/qa/egress-isolation-proof.mjs.

import { createSocket } from 'node:dgram';
import { createServer as createHttpServer, request } from 'node:http';
import { type AddressInfo, connect, createServer } from 'node:net';

import { EgressProxy } from '../../adapters/egress-proxy.adapter';
import type { DnsForwarder } from '../../types/egress.types';
import { startDnsForwarder } from '../../utilities/dns-forwarder.utility';

/** A relay and its resolver need one port number free for UDP and TCP alike: ask until one is. */
async function onSharedPort<TValue>(open: () => Promise<TValue>, tries = 10): Promise<TValue> {
  try {
    return await open();
  } catch (error: unknown) {
    if (tries <= 1) throw error;
    return onSharedPort(open, tries - 1);
  }
}

async function startFakeResolver(): Promise<{ port: number; close: () => void }> {
  const udp = createSocket('udp4');
  udp.on('message', (question, from) =>
    udp.send(`udp:${question.toString()}`, from.port, from.address),
  );
  const tcp = createServer((socket) =>
    socket.once('data', (question) => socket.end(`tcp:${question.toString()}`)),
  );
  await new Promise<void>((done) => udp.bind(0, '127.0.0.1', done));
  const { port } = udp.address();
  const close = (): void => {
    udp.close();
    tcp.close();
  };
  await new Promise<void>((done, fail) => {
    tcp.once('error', (error) => {
      udp.close();
      fail(error);
    });
    tcp.listen(port, '127.0.0.1', done);
  });
  return { port, close };
}

describe('the scraper DNS relay', () => {
  let resolver: { port: number; close: () => void };
  let relay: DnsForwarder;

  beforeAll(async () => {
    resolver = await onSharedPort(startFakeResolver);
    relay = await onSharedPort(() =>
      startDnsForwarder({ host: '127.0.0.1', port: 0 }, { host: '127.0.0.1', port: resolver.port }),
    );
  });

  afterAll(async () => {
    await relay.close();
    resolver.close();
  });

  it('relays a UDP question and its answer', async () => {
    const client = createSocket('udp4');
    const answer = await new Promise<string>((done) => {
      client.once('message', (message) => done(message.toString()));
      client.send('who is example.com', relay.port, '127.0.0.1');
    });
    client.close();

    expect(answer).toBe('udp:who is example.com');
  });

  it('relays the TCP retry of a large answer', async () => {
    const answer = await new Promise<string>((done, fail) => {
      let text = '';
      const client = connect(relay.port, '127.0.0.1', () => client.write('big'));
      client.on('data', (chunk) => (text += chunk.toString()));
      client.on('close', () => done(text));
      client.on('error', fail);
    });

    expect(answer).toBe('tcp:big');
  });
});

describe('the Host header of a plain request to an address', () => {
  const origin = createHttpServer((incoming, response) => response.end(incoming.headers.host));
  let originPort = 0;

  beforeAll(async () => {
    await new Promise<void>((done) => origin.listen(0, '127.0.0.1', done));
    originPort = (origin.address() as AddressInfo).port;
  });

  afterAll(() => {
    origin.close();
  });

  async function hostSeen(keepClientHostForAddress: boolean, target: string): Promise<string> {
    const proxy = await EgressProxy.start({
      resolve: () => Promise.resolve(['127.0.0.1']),
      isAllowed: () => true,
      allowedPorts: new Set([originPort]),
      maxDownstreamBytes: null,
      connectTimeoutMs: 3000,
      idleTimeoutMs: 5000,
      maxConnections: 4,
      keepClientHostForAddress,
    });
    const body = await new Promise<string>((done, fail) => {
      const outgoing = request(
        {
          host: '127.0.0.1',
          port: new URL(proxy.url).port,
          path: `http://${target}:${String(originPort)}/`,
          headers: { host: 'site.example' },
          setHost: false,
          agent: false,
        },
        (response) => {
          let text = '';
          response.on('data', (chunk) => (text += String(chunk)));
          response.on('end', () => done(text));
        },
      );
      outgoing.on('error', fail);
      outgoing.end();
    });
    await proxy.close();
    return body;
  }

  it('keeps the name the sidecar asked for', async () => {
    await expect(hostSeen(true, '127.0.0.1')).resolves.toBe('site.example');
  });

  it('rewrites it from the URL everywhere else', async () => {
    await expect(hostSeen(false, '127.0.0.1')).resolves.toBe(`127.0.0.1:${String(originPort)}`);
  });

  it('rewrites it from the URL when the URL names a host', async () => {
    await expect(hostSeen(true, 'other.example')).resolves.toBe(
      `other.example:${String(originPort)}`,
    );
  });
});
