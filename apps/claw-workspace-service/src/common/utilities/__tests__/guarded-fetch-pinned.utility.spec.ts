import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { type Mock, vi } from 'vitest';
import { pinnedFetch, resetInternalHostAllowlist } from '@claw/shared-utilities';

import { guardedDownloadFetch, guardedFetch } from '../guarded-fetch.utility';
import { outboundResolution } from '../outbound-resolution.utility';
import { outboundTransport } from '../outbound-transport.utility';

/**
 * ADR-245 through workspace-service's one door, with the REAL pinned transport (the vitest setup
 * replaces it for other specs), real loopback servers and a fake resolver. No real DNS.
 */
const APPROVED = '127.0.0.1';
const UNCHECKED = '127.0.0.2';

const hits: string[] = [];
let approved: http.Server;
let unchecked: http.Server;
let v6: http.Server;
let port = 0;
let v6Port = 0;

function server(machine: string): http.Server {
  return http.createServer((request, reply) => {
    hits.push(`${machine} ${request.url ?? ''} ${request.headers.authorization ?? '-'}`);
    if (request.url === '/api/v4/moved') {
      reply.writeHead(302, { location: `http://${UNCHECKED}:${String(port)}/stolen` });
      reply.end();
      return;
    }
    reply.writeHead(200, { 'content-type': 'application/json' });
    reply.end(JSON.stringify({ machine }));
  });
}

function listen(target: http.Server, host: string, wanted: number): Promise<number> {
  return new Promise((resolve) => {
    target.listen(wanted, host, () => resolve((target.address() as AddressInfo).port));
  });
}

describe('guarded-fetch with an administrator-configured base (pinned)', () => {
  const stubTransport = outboundTransport.pinned;
  const stubResolve = outboundResolution.resolve;
  let resolve: Mock<(host: string) => Promise<string[]>>;
  let globalFetch: Mock;

  beforeAll(async () => {
    approved = server(APPROVED);
    unchecked = server(UNCHECKED);
    v6 = server('::1');
    port = await listen(approved, APPROVED, 0);
    await listen(unchecked, UNCHECKED, port);
    v6Port = await listen(v6, '::1', 0);
  });

  afterAll(() => {
    for (const target of [approved, unchecked, v6]) {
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

  const base = (): string => `http://gitlab.corp.test:${String(port)}/api/v4`;
  const init = { headers: { Authorization: 'Bearer user-token' } };

  it('reaches a self-hosted server on a private address, resolved once', async () => {
    resolve.mockResolvedValueOnce([APPROVED]).mockResolvedValue([UNCHECKED]);

    const response = await guardedFetch(base(), `${base()}/user`, init);

    await expect(response.json()).resolves.toEqual({ machine: APPROVED });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(hits).toEqual([`${APPROVED} /api/v4/user Bearer user-token`]);
    expect(globalFetch).not.toHaveBeenCalled();
  });

  it('reaches one on a private IPv6 address', async () => {
    resolve.mockResolvedValue(['::1']);
    const v6Base = `http://gitlab.corp.test:${String(v6Port)}/api/v4`;

    const response = await guardedFetch(v6Base, `${v6Base}/user`, init);

    await expect(response.json()).resolves.toEqual({ machine: '::1' });
  });

  it.each(['169.254.169.254', '::ffff:a9fe:a9fe', 'fd00:ec2::254', '100.100.100.200'])(
    'sends nothing, and no token, to a name that resolves to metadata (%s)',
    async (answer) => {
      resolve.mockResolvedValue([APPROVED, answer]);

      await expect(guardedFetch(base(), `${base()}/user`, init)).rejects.toThrow(/metadata/u);
      expect(hits).toHaveLength(0);
      expect(globalFetch).not.toHaveBeenCalled();
    },
  );

  it('refuses a redirect from a configured base', async () => {
    await expect(guardedFetch(base(), `${base()}/moved`, init)).rejects.toThrow(/redirect/u);
    expect(hits).toHaveLength(1);
  });

  it('keeps the ordinary client for a *_SERVICE_URL host and a provider constant', async () => {
    vi.stubEnv('MEMORY_SERVICE_URL', 'http://memory-service:4012');
    resetInternalHostAllowlist();
    globalFetch.mockResolvedValue({ ok: true, status: 200 });

    await guardedFetch('http://memory-service:4012', 'http://memory-service:4012/api/v1/x');
    await guardedFetch('https://api.github.com', 'https://api.github.com/user');

    expect(globalFetch).toHaveBeenCalledTimes(2);
    expect(resolve).not.toHaveBeenCalled();
  });

  it.each(['10.0.0.9', APPROVED, '::1', '::ffff:7f00:1', '169.254.169.254'])(
    'never connects a download hop whose name resolves to %s',
    async (answer) => {
      resolve.mockResolvedValue([answer]);
      globalFetch.mockResolvedValue(
        new Response(null, {
          status: 302,
          headers: { location: `https://cdn.example.com:${String(port)}/f?tempauth=secret` },
        }),
      );

      const outcome = guardedDownloadFetch(
        'https://graph.microsoft.com/v1.0',
        'https://graph.microsoft.com/v1.0/content',
        init,
      );

      await expect(outcome).rejects.toThrow(/download redirect refused/u);
      await expect(outcome).rejects.not.toThrow(/tempauth|secret/u);
      expect(hits).toHaveLength(0);
      expect(globalFetch).toHaveBeenCalledTimes(1);
    },
  );
});
