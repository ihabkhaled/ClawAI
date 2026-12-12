import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  declaredHost,
  PinnedEgressErrorCode,
  resetInternalHostAllowlist,
} from '@claw/shared-utilities';
import { fetchDeclaredDestination } from '../declared-destination-fetch.utility';
import {
  httpPostBinary,
  httpReadBinaryBase64,
  httpRequest,
  httpStream,
} from '../http-client.utility';

// The setup file replaces `pinnedFetch` with the spec's own `fetch` for every other spec; this one
// proves the real pinning, so it restores the real module.
vi.mock('@claw/shared-utilities', () => vi.importActual('@claw/shared-utilities'));

type Seen = { host: string | undefined; path: string };

let server: Server;
let port: number;
let seen: Seen[];

const respond = (request: IncomingMessage, response: ServerResponse): void => {
  seen.push({ host: request.headers.host, path: request.url ?? '' });
  if (request.url === '/redirect') {
    response.writeHead(302, { Location: `http://127.0.0.1:${String(port)}/final` });
    response.end();
    return;
  }
  response.writeHead(200, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ ok: true }));
};

beforeAll(async () => {
  server = createServer(respond);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  seen = [];
  vi.stubEnv('AUTH_SERVICE_URL', 'http://auth-service:4001');
  resetInternalHostAllowlist();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetInternalHostAllowlist();
});

/** A resolver that records how often it was asked and answers a fixed address list. */
function resolverFor(addresses: string[]): {
  resolve: () => Promise<string[]>;
  calls: () => number;
} {
  let asked = 0;
  return {
    resolve: async () => {
      asked += 1;
      return addresses;
    },
    calls: () => asked,
  };
}

describe('a host the deployment chose keeps the ordinary client (allowed)', () => {
  it('uses fetch for a host a *_SERVICE_URL names, a private address included', async () => {
    vi.stubEnv('LLAMACPP_SERVICE_URL', `http://127.0.0.1:${String(port)}`);
    resetInternalHostAllowlist();
    const plain = vi.spyOn(globalThis, 'fetch');

    const response = await fetchDeclaredDestination(
      new URL(`http://127.0.0.1:${String(port)}/v1`),
      {},
    );

    expect(response.status).toBe(200);
    expect(plain).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([{ host: `127.0.0.1:${String(port)}`, path: '/v1' }]);
  });

  it('reaches a local runtime through httpRequest with no declaration of its own', async () => {
    vi.stubEnv('OLLAMA_SERVICE_URL', `http://127.0.0.1:${String(port)}`);
    resetInternalHostAllowlist();

    const answer = await httpRequest<{ ok: boolean }>({
      url: `http://127.0.0.1:${String(port)}/api/v1/ollama/generate`,
      method: 'POST',
      body: {},
    });

    expect(answer).toEqual({ status: 200, data: { ok: true }, ok: true });
  });
});

describe('an administrator-set base URL is pinned', () => {
  it('connects to the checked address and keeps the name in Host (allowed)', async () => {
    const plain = vi.spyOn(globalThis, 'fetch');
    const resolver = resolverFor(['127.0.0.1']);

    const response = await fetchDeclaredDestination(
      new URL(`http://provider.example:${String(port)}/chat`),
      {},
      { allowPrivate: true, resolve: resolver.resolve },
    );

    expect(response.status).toBe(200);
    expect(plain).not.toHaveBeenCalled();
    expect(resolver.calls()).toBe(1);
    expect(seen).toEqual([{ host: `provider.example:${String(port)}`, path: '/chat' }]);
  });

  it('refuses a private literal address, so an admin base cannot reach an internal host', async () => {
    await expect(
      fetchDeclaredDestination(new URL(`http://127.0.0.1:${String(port)}/x`), {}),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.BLOCKED_ADDRESS });
    expect(seen).toEqual([]);
  });

  it.each(['10.0.0.5', '192.168.1.20', '172.16.4.4', '::1', 'fd00::5'])(
    'refuses a name that resolves to the private address %s (DNS rebinding)',
    async (address) => {
      const resolver = resolverFor([address]);
      await expect(
        fetchDeclaredDestination(
          new URL('http://provider.example/x'),
          {},
          { resolve: resolver.resolve },
        ),
      ).rejects.toMatchObject({ code: PinnedEgressErrorCode.BLOCKED_ADDRESS });
    },
  );

  it('refuses a name with one public and one private answer', async () => {
    const resolver = resolverFor(['93.184.216.34', '10.0.0.5']);
    await expect(
      fetchDeclaredDestination(
        new URL('http://provider.example/x'),
        {},
        { resolve: resolver.resolve },
      ),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.BLOCKED_ADDRESS });
  });

  it('refuses cloud metadata even when the caller allows private addresses', async () => {
    await expect(
      fetchDeclaredDestination(
        new URL('http://169.254.169.254/latest'),
        {},
        { allowPrivate: true },
      ),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.METADATA_ADDRESS });
    const resolver = resolverFor(['169.254.169.254']);
    await expect(
      fetchDeclaredDestination(
        new URL('http://provider.example/'),
        {},
        { allowPrivate: true, resolve: resolver.resolve },
      ),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.METADATA_ADDRESS });
  });

  it('refuses a redirect to another place', async () => {
    const resolver = resolverFor(['127.0.0.1']);
    await expect(
      fetchDeclaredDestination(
        new URL(`http://provider.example:${String(port)}/redirect`),
        { redirect: 'follow' },
        { allowPrivate: true, resolve: resolver.resolve },
      ),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.REDIRECT_REFUSED });
    expect(seen.map((entry) => entry.path)).toEqual(['/redirect']);
  });
});

describe('every helper of the HTTP client pins an admin-set base', () => {
  const base = (): string => `http://127.0.0.1:${String(port)}`;

  it('httpRequest refuses a declared private base and sends nothing', async () => {
    await expect(
      httpRequest({
        url: `${base()}/v1/chat`,
        method: 'POST',
        body: {},
        allowedHosts: declaredHost(base()),
      }),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.BLOCKED_ADDRESS });
    expect(seen).toEqual([]);
  });

  it('httpStream refuses a declared private base and sends nothing', async () => {
    await expect(
      httpStream({
        url: `${base()}/v1/chat`,
        method: 'POST',
        body: {},
        allowedHosts: declaredHost(base()),
      }),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.BLOCKED_ADDRESS });
    expect(seen).toEqual([]);
  });

  it('httpPostBinary refuses a declared private base and sends nothing', async () => {
    await expect(
      httpPostBinary({
        url: `${base()}/v1/audio/speech`,
        body: {},
        timeoutMs: 5_000,
        allowedHosts: declaredHost(base()),
      }),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.BLOCKED_ADDRESS });
    expect(seen).toEqual([]);
  });

  it('httpReadBinaryBase64 answers null for a declared private base and sends nothing', async () => {
    await expect(
      httpReadBinaryBase64({ url: `${base()}/file`, allowedHosts: declaredHost(base()) }),
    ).resolves.toBeNull();
    expect(seen).toEqual([]);
  });

  it('a name that resolves to loopback is refused too', async () => {
    const named = `http://localhost:${String(port)}/v1`;
    await expect(
      httpRequest({ url: named, method: 'GET', allowedHosts: declaredHost(named) }),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.BLOCKED_ADDRESS });
    expect(seen).toEqual([]);
  });
});
