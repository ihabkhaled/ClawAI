// The egress guard over real sockets. A second loopback address stands in for a public host (the
// test rule also allows it); everything else goes through the production address rule. The proof
// with real yt-dlp and ffmpeg runs in the live-service container (see the service guide).

import { createServer, type IncomingMessage, request, type Server } from 'node:http';
import { createServer as createTcpServer, type Server as TcpServer } from 'node:net';

import { childEnvironment } from '../../../../common/utilities/process.utility';
import type * as ProcessUtility from '../../../../common/utilities/process.utility';
import { EgressProxy } from '../../adapters/egress-proxy.adapter';
import { EgressRefusal } from '../../enums/egress-refusal.enum';
import type { EgressProxyOptions } from '../../types/egress.types';
import {
  createEgressAddressRule,
  localNetworks,
  parseConnectTarget,
  parseForwardTarget,
} from '../../utilities/egress-target.utility';
import { EgressProxyService } from '../egress-proxy.service';

// `mockReset` puts the real function back (vi.fn(implementation) keeps it as the default).
vi.mock('../../../../common/utilities/process.utility', async (importOriginal) => {
  const actual = await importOriginal<typeof ProcessUtility>();
  return { ...actual, childEnvironment: vi.fn(actual.childEnvironment) };
});

const PUBLIC = '203.0.113.10';

describe('egress address rule', () => {
  const rule = createEgressAddressRule([
    { address: '172.18.0.5', prefix: 16, family: 'ipv4' },
    // A Docker network given a range that looks public.
    { address: '45.10.20.2', prefix: 24, family: 'ipv4' },
    { address: '2a01:4f8:1::2', prefix: 64, family: 'ipv6' },
  ]);

  it.each([
    '127.0.0.1',
    '127.9.9.9',
    '0.0.0.0',
    '10.1.2.3',
    '172.18.0.2',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '45.10.20.200',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:8.8.8.8',
    '::7f00:1',
    '64:ff9b::7f00:1',
    '2002:7f00:1::',
    '2001:0:4137:9e76::1',
    'fd00::1',
    'fe80::1',
    'fec0::1',
    'ff02::1',
    '2001:db8::1',
    '2a01:4f8:1::99',
    'localhost',
    '',
  ])('refuses %j', (address) => {
    expect(rule(address)).toBe(false);
  });

  it.each(['8.8.8.8', '142.250.1.1', '45.10.21.1', '2606:4700::1111', '2a01:4f8:2::1'])(
    'allows the public address %s',
    (address) => {
      expect(rule(address)).toBe(true);
    },
  );

  it('reads the subnets of the machine own interfaces', () => {
    const networks = localNetworks({
      eth0: [
        {
          address: '172.18.0.5',
          cidr: '172.18.0.5/16',
          family: 'IPv4',
          internal: false,
          mac: '',
          netmask: '255.255.0.0',
        },
      ],
    });
    expect(networks).toEqual([{ address: '172.18.0.5', prefix: 16, family: 'ipv4' }]);
  });
});

describe('egress request lines', () => {
  it('normalizes odd IPv4 spellings before they are judged', () => {
    expect(parseConnectTarget('2130706433:443')).toEqual({ host: '127.0.0.1', port: 443 });
    expect(parseConnectTarget('0x7f.1:443')).toEqual({ host: '127.0.0.1', port: 443 });
    expect(parseConnectTarget('[::1]:443')).toEqual({ host: '::1', port: 443 });
  });

  it.each([
    'a@b:443',
    'host:443/x',
    'host',
    'host:0',
    'host:70000',
    'ho st:443',
    'host:443\r\nX: y',
    '',
  ])('refuses the CONNECT line %j', (line) => {
    expect(parseConnectTarget(line)).toBeNull();
  });

  it.each(['/etc/passwd', 'ftp://x/', 'https://x/', 'http://a:b@x/', 'file:///x', ''])(
    'refuses the forward target %j',
    (target) => {
      expect(parseForwardTarget(target)).toBeNull();
    },
  );
});

describe('egress proxy over real sockets', () => {
  const resolved: string[] = [];
  let origin: Server;
  let originPort = 0;
  let canary: TcpServer;
  let canaryPort = 0;
  let canaryHits = 0;
  const seen: IncomingMessage[] = [];
  const open: EgressProxy[] = [];

  const answers: Record<string, string[]> = {
    'public.test': ['127.0.0.2'],
    'inside.test': ['127.0.0.1'],
    'mixed.test': ['127.0.0.2', '127.0.0.1'],
    'private.test': ['10.0.0.8'],
    'gone.test': [],
  };

  async function start(overrides: Partial<EgressProxyOptions> = {}): Promise<EgressProxy> {
    const rule = createEgressAddressRule(localNetworks());
    const proxy = await EgressProxy.start({
      resolve: (host) => {
        resolved.push(host);
        return Promise.resolve(answers[host] ?? []);
      },
      // 127.0.0.2 stands in for a public host.
      isAllowed: (address) => address === '127.0.0.2' || rule(address),
      allowedPorts: new Set([originPort, canaryPort, 443]),
      maxDownstreamBytes: null,
      connectTimeoutMs: 2000,
      idleTimeoutMs: 5000,
      maxConnections: 16,
      ...overrides,
    });
    open.push(proxy);
    return proxy;
  }

  function get(
    proxy: EgressProxy,
    target: string,
    headers: Record<string, string> = {},
  ): Promise<{ status: number; body: string }> {
    return new Promise((done, fail) => {
      const outgoing = request(
        { host: '127.0.0.1', port: new URL(proxy.url).port, path: target, headers, agent: false },
        (response) => {
          let body = '';
          response.on('data', (chunk) => (body += String(chunk)));
          response.on('end', () => done({ status: response.statusCode ?? 0, body }));
          response.on('error', fail);
        },
      );
      outgoing.on('error', fail);
      outgoing.end();
    });
  }

  /** The status of a CONNECT and, when it opens, what comes back through the tunnel. */
  function connect(
    proxy: EgressProxy,
    authority: string,
  ): Promise<{ status: number; body: string }> {
    return new Promise((done, fail) => {
      const outgoing = request({
        host: '127.0.0.1',
        port: new URL(proxy.url).port,
        method: 'CONNECT',
        path: authority,
        agent: false,
      });
      outgoing.on('connect', (response, socket) => {
        if (response.statusCode !== 200) {
          socket.destroy();
          done({ status: response.statusCode ?? 0, body: '' });
          return;
        }
        let body = '';
        socket.on('data', (chunk) => (body += String(chunk)));
        socket.on('close', () => done({ status: 200, body }));
        socket.write('GET /tunnelled HTTP/1.1\r\nHost: public.test\r\nConnection: close\r\n\r\n');
      });
      outgoing.on('error', fail);
      outgoing.end();
    });
  }

  beforeAll(async () => {
    origin = createServer((incoming, response) => {
      seen.push(incoming);
      if (incoming.url === '/hop') {
        response.writeHead(302, { location: `http://inside.test:${String(canaryPort)}/` }).end();
        return;
      }
      response.end(incoming.url === '/big' ? 'x'.repeat(100_000) : 'public page');
    });
    await new Promise<void>((done) => origin.listen(0, '127.0.0.2', () => done()));
    originPort = (origin.address() as { port: number }).port;
    canary = createTcpServer((socket) => {
      canaryHits += 1;
      socket.end('SECRET');
    });
    await new Promise<void>((done) => canary.listen(0, '127.0.0.1', () => done()));
    canaryPort = (canary.address() as { port: number }).port;
  });

  afterAll(async () => {
    await Promise.all(open.map((proxy) => proxy.close()));
    origin.close();
    canary.close();
  });

  beforeEach(() => {
    resolved.length = 0;
    seen.length = 0;
    canaryHits = 0;
  });

  it('forwards to a public host by the address it checked, with the URL own Host header', async () => {
    const proxy = await start();
    const answer = await get(proxy, `http://public.test:${String(originPort)}/page?q=1`, {
      host: 'claw-pg-live',
      'proxy-authorization': 'Basic c2VjcmV0',
      connection: 'x-drop',
      'x-drop': '1',
    });
    expect(answer).toEqual({ status: 200, body: 'public page' });
    expect(resolved).toEqual(['public.test']);
    expect(seen[0]?.url).toBe('/page?q=1');
    expect(seen[0]?.headers.host).toBe(`public.test:${String(originPort)}`);
    expect(seen[0]?.headers['proxy-authorization']).toBeUndefined();
    expect(seen[0]?.headers['x-drop']).toBeUndefined();
  });

  it('tunnels to a public host and counts the bytes', async () => {
    const proxy = await start();
    const answer = await connect(proxy, `public.test:${String(originPort)}`);
    expect(answer.status).toBe(200);
    expect(answer.body).toContain('public page');
    expect(proxy.stats().bytesDown).toBeGreaterThan(0n);
    expect(proxy.stats().bytesUp).toBeGreaterThan(0n);
  });

  it.each(['inside.test', 'mixed.test', 'private.test', '127.0.0.1', '2130706433', '[::1]'])(
    'refuses %s for a tunnel and for a forwarded request, and never reaches the canary',
    async (host) => {
      const proxy = await start();
      const tunnel = await connect(proxy, `${host}:${String(canaryPort)}`);
      const forward = await get(proxy, `http://${host}:${String(canaryPort)}/secret`);
      expect(tunnel.status).toBe(403);
      expect(forward).toEqual({ status: 403, body: '' });
      expect(proxy.stats().refused[EgressRefusal.INTERNAL]).toBe(2);
      expect(canaryHits).toBe(0);
    },
  );

  it('judges a redirect target again, because the client has to ask the guard for it', async () => {
    const proxy = await start();
    const first = await get(proxy, `http://public.test:${String(originPort)}/hop`);
    expect(first.status).toBe(302);
    const second = await get(proxy, `http://inside.test:${String(canaryPort)}/`);
    expect(second.status).toBe(403);
    expect(canaryHits).toBe(0);
  });

  it('asks the resolver once per connection, so a rebinding answer is judged when it is used', async () => {
    const flips = ['127.0.0.2', '127.0.0.1', '127.0.0.1'];
    let asked = 0;
    const proxy = await start({ resolve: () => Promise.resolve([flips[asked++] ?? '127.0.0.1']) });
    expect((await connect(proxy, `r.test:${String(originPort)}`)).status).toBe(200);
    expect((await connect(proxy, `r.test:${String(canaryPort)}`)).status).toBe(403);
    expect(asked).toBe(2);
    expect(canaryHits).toBe(0);
  });

  it('refuses another port, a malformed line and an unknown name', async () => {
    const proxy = await start({ allowedPorts: new Set([443]) });
    expect((await connect(proxy, `public.test:${String(originPort)}`)).status).toBe(403);
    expect((await connect(proxy, 'a@public.test:443')).status).toBe(403);
    expect((await connect(proxy, 'gone.test:443')).status).toBe(502);
    expect((await get(proxy, '/latest/meta-data/')).status).toBe(403);
    const { refused } = proxy.stats();
    expect(refused[EgressRefusal.PORT]).toBe(1);
    expect(refused[EgressRefusal.MALFORMED]).toBe(2);
    expect(refused[EgressRefusal.UNRESOLVED]).toBe(1);
  });

  it('cuts every connection at the byte cap and says so once', async () => {
    const overflow = vi.fn();
    const proxy = await start({ maxDownstreamBytes: 500n, onOverflow: overflow });
    await get(proxy, `http://public.test:${String(originPort)}/big`).catch(() => null);
    expect(proxy.stats().overflowed).toBe(true);
    expect(overflow).toHaveBeenCalledTimes(1);
  });

  it('listens on loopback only and takes nothing after close', async () => {
    const proxy = await start();
    expect(new URL(proxy.url).hostname).toBe('127.0.0.1');
    await proxy.close();
    await expect(get(proxy, 'http://public.test/')).rejects.toThrow();
  });
});

describe('egress proxy service', () => {
  const guard = { resolveHost: vi.fn() };
  let saved: string | undefined;

  beforeEach(() => {
    saved = process.env['NO_PROXY'];
    delete process.env['NO_PROXY'];
    delete process.env['no_proxy'];
  });

  afterEach(() => {
    vi.mocked(childEnvironment).mockReset();
    if (saved === undefined) delete process.env['NO_PROXY'];
    else process.env['NO_PROXY'] = saved;
  });

  it('shares one proxy for Live and opens one per run', async () => {
    const service = new EgressProxyService(guard as never);
    const first = await service.liveProxyUrl();
    expect(await service.liveProxyUrl()).toBe(first);
    const run = await service.openRun({ maxDownstreamBytes: 1n });
    expect(run.url).not.toBe(first);
    await run.close();
    await service.onModuleDestroy();
  });

  it('runs tools when the service itself has NO_PROXY, which never reaches them', async () => {
    process.env['NO_PROXY'] = 'redis';
    expect(childEnvironment()).not.toHaveProperty('NO_PROXY');
    const service = new EgressProxyService(guard as never);
    await expect(service.liveProxyUrl()).resolves.toContain('http://127.0.0.1:');
    await service.onModuleDestroy();
  });

  it('runs no tool if a bypass list ever reaches the child environment again', async () => {
    vi.mocked(childEnvironment).mockReturnValue({ NO_PROXY: 'redis' });
    const service = new EgressProxyService(guard as never);
    await expect(service.liveProxyUrl()).rejects.toThrow('EGRESS_BYPASS_ENVIRONMENT');
    await expect(service.openRun({ maxDownstreamBytes: null })).rejects.toThrow(
      'EGRESS_BYPASS_ENVIRONMENT',
    );
  });

  it('refuses an address inside the machine own networks through the real rule', async () => {
    const service = new EgressProxyService({
      resolveHost: () => Promise.resolve(['127.0.0.1']),
    } as never);
    const run = await service.openRun({ maxDownstreamBytes: null });
    const status = await new Promise<number>((done) => {
      const outgoing = request({
        host: '127.0.0.1',
        port: new URL(run.url).port,
        method: 'CONNECT',
        path: `${PUBLIC}.example:443`,
        agent: false,
      });
      outgoing.on('connect', (response, socket) => {
        socket.destroy();
        done(response.statusCode ?? 0);
      });
      outgoing.end();
    });
    expect(status).toBe(403);
    await run.close();
  });
});
