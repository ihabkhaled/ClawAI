import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { type Mock, vi } from 'vitest';
import { declaredHost, pinnedFetch, resetInternalHostAllowlist } from '@claw/shared-utilities';

import { httpGet, httpGetText, httpPost } from '../http.utility';
import { outboundResolution, outboundTransport } from '../../constants/outbound.constants';

/**
 * ADR-245: a connector base URL is typed by an administrator. It may be private on purpose
 * (local Ollama, a self-hosted gateway) and must keep working; its NAME must never resolve to
 * cloud metadata, and the connection must go to the checked address. Real pinned client, real
 * loopback servers, fake resolver.
 */
const APPROVED = '127.0.0.1';
const UNCHECKED = '127.0.0.2';

const hits: string[] = [];
let approved: http.Server;
let unchecked: http.Server;
let port = 0;

function server(machine: string): http.Server {
  return http.createServer((request, reply) => {
    let body = '';
    request.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')));
    request.on('end', () => {
      hits.push(`${machine} ${request.method ?? ''} ${request.url ?? ''} ${body}`);
      if (request.url === '/v1/moved') {
        reply.writeHead(302, { location: `http://${UNCHECKED}:${String(port)}/stolen` });
        reply.end();
        return;
      }
      reply.writeHead(200, { 'content-type': 'application/json' });
      reply.end(JSON.stringify({ machine }));
    });
  });
}

describe('connector HTTP to an administrator-configured base URL', () => {
  const stubTransport = outboundTransport.pinned;
  const stubResolve = outboundResolution.resolve;
  let resolve: Mock<(host: string) => Promise<string[]>>;
  let globalFetch: Mock;

  beforeAll(async () => {
    approved = server(APPROVED);
    unchecked = server(UNCHECKED);
    await new Promise<void>((done) => approved.listen(0, APPROVED, done));
    port = (approved.address() as AddressInfo).port;
    await new Promise<void>((done) => unchecked.listen(port, UNCHECKED, done));
  });

  afterAll(() => {
    for (const target of [approved, unchecked]) {
      target.closeAllConnections();
      target.close();
    }
  });

  beforeEach(() => {
    hits.length = 0;
    outboundTransport.pinned = pinnedFetch;
    resolve = vi.fn<(host: string) => Promise<string[]>>().mockResolvedValue([APPROVED]);
    outboundResolution.resolve = resolve;
    globalFetch = vi.fn();
    vi.stubGlobal('fetch', globalFetch);
  });

  afterEach(() => {
    outboundTransport.pinned = stubTransport;
    outboundResolution.resolve = stubResolve;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    resetInternalHostAllowlist();
  });

  const url = (path: string): string => `http://gateway.corp.test:${String(port)}${path}`;
  const options = (path: string) => ({ url: url(path), allowedHosts: declaredHost(url(path)) });

  it('reaches a private gateway with GET, POST and text, pinned to the checked address', async () => {
    resolve.mockResolvedValueOnce([APPROVED]).mockResolvedValue([UNCHECKED]);
    await expect(httpGet(options('/v1/models'))).resolves.toMatchObject({
      ok: true,
      data: { machine: APPROVED },
    });
    expect(resolve).toHaveBeenCalledTimes(1);
    resolve.mockResolvedValue([APPROVED]);

    await httpPost({ ...options('/v1/chat'), body: { a: 1 } });
    await expect(httpGetText(options('/v1/page'))).resolves.toMatchObject({ status: 200 });

    expect(hits).toEqual([
      `${APPROVED} GET /v1/models `,
      `${APPROVED} POST /v1/chat {"a":1}`,
      `${APPROVED} GET /v1/page `,
    ]);
    expect(globalFetch).not.toHaveBeenCalled();
  });

  it.each(['169.254.169.254', '::ffff:a9fe:a9fe', 'fd00:ec2::254'])(
    'sends nothing to a name that resolves to metadata (%s)',
    async (answer) => {
      resolve.mockResolvedValue([answer]);

      await expect(httpGet(options('/v1/models'))).rejects.toThrow(/metadata/u);
      await expect(httpPost({ ...options('/v1/chat'), body: {} })).rejects.toThrow(/metadata/u);
      await expect(httpGetText(options('/v1/page'))).rejects.toThrow(/metadata/u);
      expect(hits).toHaveLength(0);
    },
  );

  it('refuses a redirect', async () => {
    await expect(httpGet(options('/v1/moved'))).rejects.toThrow(/redirect/u);
    expect(hits).toHaveLength(1);
  });

  it.each(['10.0.0.9', APPROVED, '::1', '::ffff:10.0.0.9'])(
    'a public-only destination (a provider definition) never reaches a name resolving to %s',
    async (answer) => {
      resolve.mockResolvedValue([answer]);

      await expect(httpGet({ ...options('/v1/models'), publicOnly: true })).rejects.toThrow(
        /private or reserved/u,
      );
      await expect(
        httpPost({ ...options('/v1/chat'), body: {}, publicOnly: true }),
      ).rejects.toThrow(/private or reserved/u);
      expect(hits).toHaveLength(0);
    },
  );

  it('keeps the ordinary client for the *_URL hosts (local Ollama, internal services)', async () => {
    vi.stubEnv('OLLAMA_BASE_URL', 'http://ollama:11434');
    vi.stubEnv('ROUTING_SERVICE_URL', 'http://routing-service:4004');
    resetInternalHostAllowlist();
    globalFetch.mockImplementation(() => Promise.resolve(new Response('{"models":[]}')));

    await httpGet({ url: 'http://ollama:11434/api/tags' });
    await httpGet({ url: 'http://routing-service:4004/api/v1/internal/x' });

    expect(globalFetch).toHaveBeenCalledTimes(2);
    expect(resolve).not.toHaveBeenCalled();
  });
});
