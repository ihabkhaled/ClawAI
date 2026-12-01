import http from 'node:http';
import type { AddressInfo, LookupFunction } from 'node:net';
import { gzipSync } from 'node:zlib';

import { HttpMethod } from '@claw/shared-types';

import { httpRequest } from '../../http-client/fetch-client.utility';
import { resetInternalHostAllowlist } from '../../http-client/internal-hosts.utility';
import { PinnedEgressErrorCode } from '../pinned-egress-error-code.enum';
import { pinnedFetch } from '../pinned-fetch.utility';
import { isPlatformChosenHost } from '../platform-host.utility';
import type { AddressResolver, PinnedFetchOptions } from '../pinned-egress.types';
import type { SeenRequest } from './pinned-egress.test-types';

/**
 * Real sockets, no mocks. Two loopback servers on ONE port: `.1` is the "approved" machine and
 * `.2` the one an attacker wants reached. A fake resolver is the only DNS these tests use.
 */
const FIRST = '127.0.0.1';
const SECOND = '127.0.0.2';

const seen: SeenRequest[] = [];
let first: http.Server;
let second: http.Server;
let ipv6: http.Server;
let port = 0;
let ipv6Port = 0;

function handler(machine: string): http.RequestListener {
  return (request, reply) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      seen.push({
        machine,
        method: request.method ?? '',
        path: request.url ?? '',
        headers: request.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });
      route(request.url ?? '', reply, machine);
    });
  };
}

/** Where `/r/<status>/<n>` points. A test registers the target: the server never echoes a request. */
const redirectTargets: string[] = [];

function route(url: string, reply: http.ServerResponse, machine: string): void {
  const redirect = /^\/r\/(\d{3})\/(\d+)$/u.exec(url);
  if (redirect !== null) {
    reply.writeHead(Number(redirect[1]), { location: redirectTargets[Number(redirect[2])] });
    reply.end();
    return;
  }
  if (url === '/loop') {
    reply.writeHead(302, { location: '/loop' });
    reply.end();
    return;
  }
  if (url === '/gz') {
    reply.writeHead(200, { 'content-encoding': 'gzip', 'content-type': 'text/plain' });
    reply.end(gzipSync('zipped body'));
    return;
  }
  if (url === '/slow') {
    return;
  }
  if (url === '/empty') {
    reply.writeHead(204);
    reply.end();
    return;
  }
  reply.writeHead(200, { 'content-type': 'application/json' });
  reply.end(JSON.stringify({ machine }));
}

function listen(server: http.Server, host: string, wanted: number): Promise<number> {
  return new Promise((resolve) => {
    server.listen(wanted, host, () => resolve((server.address() as AddressInfo).port));
  });
}

beforeAll(async () => {
  first = http.createServer(handler(FIRST));
  second = http.createServer(handler(SECOND));
  ipv6 = http.createServer(handler('::1'));
  port = await listen(first, FIRST, 0);
  await listen(second, SECOND, port);
  ipv6Port = await listen(ipv6, '::1', 0);
});

afterAll(() => {
  for (const server of [first, second, ipv6]) {
    server.closeAllConnections();
    server.close();
  }
});

beforeEach(() => {
  seen.length = 0;
});

const table =
  (names: Record<string, string>): AddressResolver =>
  (host) => {
    const address = names[host];
    return address === undefined
      ? Promise.reject(new Error(`ENOTFOUND ${host}`))
      : Promise.resolve([address]);
  };

/** Only `gateway.test` may be private: what an administrator configured. */
const options = (resolve: AddressResolver): PinnedFetchOptions => ({
  resolve,
  allowPrivate: (url) => url.hostname === 'gateway.test',
});

const gateway = (path: string): string => `http://gateway.test:${String(port)}${path}`;
const redirectVia = (status: number, to: string): string =>
  gateway(`/r/${String(status)}/${String(redirectTargets.push(to) - 1)}`);

describe('pinnedFetch: the connection goes to the checked address', () => {
  it('resolves once and keeps the name in Host, whatever DNS says a moment later', async () => {
    const resolve = vi
      .fn<AddressResolver>()
      .mockResolvedValueOnce([FIRST])
      .mockResolvedValue([SECOND]);

    const response = await pinnedFetch(gateway('/a'), {}, options(resolve));

    await expect(response.json()).resolves.toEqual({ machine: FIRST });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(seen[0]?.headers.host).toBe(`gateway.test:${String(port)}`);
  });

  it('never reaches a name that resolves inside when private is not allowed', async () => {
    await expect(
      pinnedFetch(
        `http://public.example.com:${String(port)}/`,
        {},
        options(table({ 'public.example.com': FIRST })),
      ),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.BLOCKED_ADDRESS });
    expect(seen).toHaveLength(0);
  });

  it('allows nothing private by default', async () => {
    await expect(pinnedFetch(`http://${FIRST}:${String(port)}/`)).rejects.toMatchObject({
      code: PinnedEgressErrorCode.BLOCKED_ADDRESS,
    });
    expect(seen).toHaveLength(0);
  });

  it('does not reuse a socket another client opened to the same name', async () => {
    // A name no other test uses: the only pooled socket for it is the one opened below.
    const name = 'pooled.test';
    const lookup: LookupFunction = (_host, lookupOptions, callback) => {
      if (lookupOptions.all === true) callback(null, [{ address: SECOND, family: 4 }]);
      else callback(null, SECOND, 4);
    };
    await new Promise<void>((resolve, reject) => {
      const request = http.request({ hostname: name, port, path: '/warm', lookup }, (reply) => {
        reply.resume();
        reply.on('end', () => resolve());
      });
      request.on('error', reject);
      request.end();
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    const response = await pinnedFetch(
      `http://${name}:${String(port)}/a`,
      {},
      { resolve: table({ [name]: FIRST }), allowPrivate: true },
    );

    await expect(response.json()).resolves.toEqual({ machine: FIRST });
  });

  it.each(['file:///etc/passwd', 'ftp://gateway.test/x', 'http://user:pw@gateway.test/x', '/x'])(
    'refuses %s',
    async (url) => {
      await expect(
        pinnedFetch(url, {}, options(table({ 'gateway.test': FIRST }))),
      ).rejects.toThrow();
      expect(seen).toHaveLength(0);
    },
  );

  it('refuses plain http when the caller asks for https only', async () => {
    await expect(
      pinnedFetch(
        gateway('/a'),
        {},
        { ...options(table({ 'gateway.test': FIRST })), httpsOnly: true },
      ),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.BLOCKED_PROTOCOL });
  });
});

describe('pinnedFetch: IPv6', () => {
  it('reaches an allowed ::1 answer', async () => {
    const response = await pinnedFetch(
      `http://gateway.test:${String(ipv6Port)}/v6`,
      {},
      options(table({ 'gateway.test': '::1' })),
    );

    await expect(response.json()).resolves.toEqual({ machine: '::1' });
  });

  it.each(['[::1]', '[::ffff:127.0.0.1]', '[::ffff:7f00:1]', '[0:0:0:0:0:ffff:7f00:1]'])(
    'refuses the literal %s',
    async (literal) => {
      await expect(pinnedFetch(`http://${literal}:${String(ipv6Port)}/v6`)).rejects.toMatchObject({
        code: PinnedEgressErrorCode.BLOCKED_ADDRESS,
      });
      expect(seen).toHaveLength(0);
    },
  );
});

describe('pinnedFetch: every redirect hop is checked again', () => {
  const names = table({ 'gateway.test': FIRST, 'evil.example.com': SECOND });

  it('refuses a redirect by default', async () => {
    await expect(pinnedFetch(redirectVia(302, '/a'), {}, options(names))).rejects.toMatchObject({
      code: PinnedEgressErrorCode.REDIRECT_REFUSED,
    });
    expect(seen).toHaveLength(1);
  });

  it('hands a manual redirect back untouched', async () => {
    const response = await pinnedFetch(
      redirectVia(302, '/a'),
      { redirect: 'manual' },
      options(names),
    );

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/a');
    expect(seen).toHaveLength(1);
  });

  it('never sends the hop when the new name resolves inside the network', async () => {
    await expect(
      pinnedFetch(
        redirectVia(302, `http://evil.example.com:${String(port)}/steal`),
        { redirect: 'follow' },
        options(names),
      ),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.BLOCKED_ADDRESS });
    expect(seen.map((entry) => entry.machine)).toEqual([FIRST]);
  });

  it.each([
    `http://127.0.0.2/steal`,
    'http://169.254.169.254/latest/meta-data',
    'http://[::ffff:a9fe:a9fe]/',
    'file:///etc/passwd',
    'http://user:pw@gateway.test/x',
  ])('never sends a hop to %s', async (target) => {
    await expect(
      pinnedFetch(redirectVia(302, target), { redirect: 'follow' }, options(names)),
    ).rejects.toThrow();
    expect(seen).toHaveLength(1);
  });

  it('keeps credentials on the same origin and drops them on another one', async () => {
    const headers = { authorization: 'Bearer t', cookie: 'a=1', 'x-keep': 'yes' };
    await pinnedFetch(redirectVia(307, '/same'), { headers, redirect: 'follow' }, options(names));
    await pinnedFetch(
      redirectVia(307, `http://other.test:${String(port)}/other`),
      { headers, redirect: 'follow' },
      { resolve: table({ 'gateway.test': FIRST, 'other.test': SECOND }), allowPrivate: () => true },
    );

    const same = seen.find((entry) => entry.path === '/same');
    const other = seen.find((entry) => entry.path === '/other');
    expect(same?.headers.authorization).toBe('Bearer t');
    expect(other?.headers.authorization).toBeUndefined();
    expect(other?.headers.cookie).toBeUndefined();
    expect(other?.headers['x-keep']).toBe('yes');
  });

  it.each([
    [307, 'POST', 'payload'],
    [308, 'POST', 'payload'],
    [303, 'GET', ''],
    [302, 'GET', ''],
    [301, 'GET', ''],
  ])('after a %i a POST continues as %s', async (status, method, body) => {
    await pinnedFetch(
      redirectVia(status, '/next'),
      { method: 'POST', body: 'payload', redirect: 'follow' },
      options(names),
    );

    const next = seen.find((entry) => entry.path === '/next');
    expect(next?.method).toBe(method);
    expect(next?.body).toBe(body);
  });

  it('stops after the redirect limit', async () => {
    await expect(
      pinnedFetch(gateway('/loop'), { redirect: 'follow' }, { ...options(names), maxRedirects: 3 }),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.TOO_MANY_REDIRECTS });
    expect(seen).toHaveLength(4);
  });
});

describe('pinnedFetch: behaves like fetch on the wire', () => {
  const names = table({ 'gateway.test': FIRST });

  it('sends a form body with its content type and length', async () => {
    await pinnedFetch(
      gateway('/form'),
      { method: 'POST', body: new URLSearchParams({ a: '1 2' }) },
      options(names),
    );

    expect(seen[0]?.body).toBe('a=1+2');
    expect(seen[0]?.headers['content-type']).toContain('application/x-www-form-urlencoded');
    expect(seen[0]?.headers['content-length']).toBe('5');
  });

  it('never lets a caller header replace Host', async () => {
    await pinnedFetch(gateway('/a'), { headers: { host: 'claw-auth-service' } }, options(names));

    expect(seen[0]?.headers.host).toBe(`gateway.test:${String(port)}`);
  });

  it('decodes gzip and serves an empty 204', async () => {
    const zipped = await pinnedFetch(gateway('/gz'), {}, options(names));
    const empty = await pinnedFetch(gateway('/empty'), {}, options(names));

    await expect(zipped.text()).resolves.toBe('zipped body');
    expect(zipped.headers.get('content-encoding')).toBeNull();
    expect(empty.status).toBe(204);
    await expect(empty.text()).resolves.toBe('');
  });

  it('rejects with the reason of the abort signal', async () => {
    await expect(
      pinnedFetch(gateway('/slow'), { signal: AbortSignal.timeout(50) }, options(names)),
    ).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it('rejects a connection that cannot be opened', async () => {
    await expect(pinnedFetch('http://gateway.test:1/', {}, options(names))).rejects.toThrow();
  });
});

describe('platform-chosen destinations keep working', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetInternalHostAllowlist();
  });

  it('knows the *_URL hosts of the environment, the constants and the extra hosts', () => {
    vi.stubEnv('OLLAMA_BASE_URL', 'http://ollama:11434');
    resetInternalHostAllowlist();

    expect(isPlatformChosenHost(new URL('http://ollama:11434/api/tags'))).toBe(true);
    expect(isPlatformChosenHost(new URL('https://accept.paymob.com/api'))).toBe(true);
    expect(
      isPlatformChosenHost(new URL('https://api.github.com/user'), new Set(['api.github.com'])),
    ).toBe(true);
    expect(isPlatformChosenHost(new URL('http://ollama:9999/'))).toBe(false);
    expect(isPlatformChosenHost(new URL('http://gitlab.corp.test/'))).toBe(false);
  });

  it('the shared HTTP client still reaches a private *_SERVICE_URL host', async () => {
    vi.stubEnv('MEMORY_SERVICE_URL', `http://${FIRST}:${String(port)}`);
    resetInternalHostAllowlist();

    const response = await httpRequest<{ machine: string }>({
      url: `http://${FIRST}:${String(port)}/api/v1/x`,
      method: HttpMethod.GET,
    });

    expect(response.data.machine).toBe(FIRST);
  });
});
