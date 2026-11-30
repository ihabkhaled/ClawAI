// The highlight worker's route to the internet (ADR-237): its loopback guard chains to the
// highlight-egress proxy, which resolves and judges names. Two real proxies over real sockets; a
// second loopback address stands in for a public host (only the gate's test rule allows it). The
// container-level proof is scripts/qa/highlight-worker-network-proof.mjs.

import { createServer, request, type Server } from 'node:http';
import { createServer as createTcpServer, type Server as TcpServer } from 'node:net';

import { EgressProxy } from '../../adapters/egress-proxy.adapter';
import { EgressRefusal } from '../../enums/egress-refusal.enum';
import type { EgressProxyOptions, EgressTarget } from '../../types/egress.types';
import { startEgressGate } from '../../utilities/egress-gate.utility';
import { createEgressAddressRule, localNetworks } from '../../utilities/egress-target.utility';
import { openEgressTunnel, parseEgressUpstream } from '../../utilities/egress-upstream.utility';
import { EgressProxyService } from '../egress-proxy.service';

describe('parseEgressUpstream', () => {
  it('reads http://host:port', () => {
    expect(parseEgressUpstream('http://highlight-egress:3128')).toEqual({
      host: 'highlight-egress',
      port: 3128,
    });
    expect(parseEgressUpstream('http://[::1]:3128')).toEqual({ host: '::1', port: 3128 });
  });

  it.each([
    '',
    'highlight-egress:3128',
    'https://highlight-egress:3128',
    'http://highlight-egress',
    'http://user:pass@highlight-egress:3128',
    'http://highlight-egress:3128/path',
    'http://highlight-egress:3128?x=1',
    'socks5://highlight-egress:3128',
  ])('refuses %j', (value) => {
    expect(parseEgressUpstream(value)).toBeNull();
  });
});

describe('a worker guard behind the egress gate', () => {
  const localResolve = vi.fn((_host: string) => Promise.resolve<string[]>([]));
  const gateAsked: string[] = [];
  let origin: Server;
  let originPort = 0;
  let canary: TcpServer;
  let canaryPort = 0;
  let canaryHits = 0;
  let gate: EgressProxy;
  const open: EgressProxy[] = [];

  const answers: Record<string, string[]> = {
    'public.test': ['127.0.0.2'],
    'inside.test': ['127.0.0.1'],
    'gone.test': [],
  };

  const upstreamOf = (proxy: EgressProxy): EgressTarget => {
    const target = parseEgressUpstream(proxy.url);
    if (target === null) throw new Error('the gate has no address');
    return target;
  };

  function options(overrides: Partial<EgressProxyOptions> = {}): EgressProxyOptions {
    return {
      resolve: localResolve,
      isAllowed: createEgressAddressRule(localNetworks()),
      allowedPorts: new Set([originPort, canaryPort, 443]),
      maxDownstreamBytes: null,
      connectTimeoutMs: 3000,
      idleTimeoutMs: 5000,
      maxConnections: 16,
      ...overrides,
    };
  }

  /** The worker's loopback guard, chained to the gate. */
  async function workerGuard(overrides: Partial<EgressProxyOptions> = {}): Promise<EgressProxy> {
    const proxy = await EgressProxy.start(options({ upstream: upstreamOf(gate), ...overrides }));
    open.push(proxy);
    return proxy;
  }

  function get(proxy: EgressProxy, target: string): Promise<{ status: number; body: string }> {
    return new Promise((done, fail) => {
      const outgoing = request(
        { host: '127.0.0.1', port: new URL(proxy.url).port, path: target, agent: false },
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

  const connectThrough = (proxy: EgressProxy, host: string, port: number) =>
    openEgressTunnel(upstreamOf(proxy), { host, port }, 3000);

  beforeAll(async () => {
    origin = createServer((_incoming, response) => response.end('public page'));
    await new Promise<void>((done) => origin.listen(0, '127.0.0.2', () => done()));
    originPort = (origin.address() as { port: number }).port;
    canary = createTcpServer((socket) => {
      canaryHits += 1;
      socket.end('SECRET');
    });
    await new Promise<void>((done) => canary.listen(0, '127.0.0.1', () => done()));
    canaryPort = (canary.address() as { port: number }).port;
    const rule = createEgressAddressRule(localNetworks());
    gate = await EgressProxy.start(
      options({
        listen: { host: '127.0.0.1', port: 0 },
        resolve: (host) => {
          gateAsked.push(host);
          return Promise.resolve(answers[host] ?? []);
        },
        isAllowed: (address) => address === '127.0.0.2' || rule(address),
      }),
    );
    open.push(gate);
  });

  afterAll(async () => {
    await Promise.all(open.map((proxy) => proxy.close()));
    origin.close();
    canary.close();
  });

  beforeEach(() => {
    localResolve.mockClear();
    gateAsked.length = 0;
    canaryHits = 0;
  });

  it('sends a name on without resolving it: only the gate resolves', async () => {
    const worker = await workerGuard();
    const answer = await get(worker, `http://public.test:${String(originPort)}/page`);
    expect(answer).toEqual({ status: 200, body: 'public page' });
    expect(gateAsked).toEqual(['public.test']);
    expect(localResolve).not.toHaveBeenCalled();
    expect(worker.stats().bytesDown).toBeGreaterThan(0n);
  });

  it('tunnels a CONNECT through both hops', async () => {
    const worker = await workerGuard();
    const tunnel = await connectThrough(worker, 'public.test', originPort);
    expect(tunnel.status).toBe(200);
    tunnel.socket?.destroy();
    expect(gateAsked).toEqual(['public.test']);
  });

  it('counts the gate refusal of an inside name as INTERNAL and answers 403', async () => {
    const worker = await workerGuard();
    const tunnel = await connectThrough(worker, 'inside.test', canaryPort);
    const forward = await get(worker, `http://inside.test:${String(canaryPort)}/secret`);
    expect(tunnel).toEqual({ socket: null, status: 403 });
    expect(forward).toEqual({ status: 403, body: '' });
    expect(worker.stats().refused[EgressRefusal.INTERNAL]).toBe(2);
    expect(canaryHits).toBe(0);
  });

  it('still judges an IP literal itself, before the gate is asked', async () => {
    const worker = await workerGuard();
    const tunnel = await connectThrough(worker, '169.254.169.254', 443);
    expect(tunnel.status).toBe(403);
    expect(worker.stats().refused[EgressRefusal.INTERNAL]).toBe(1);
    expect(gate.stats().refused[EgressRefusal.INTERNAL]).toBe(2);
  });

  it('answers 502 for a name the gate cannot resolve, and never counts it as inside', async () => {
    const worker = await workerGuard();
    expect((await connectThrough(worker, 'gone.test', 443)).status).toBe(502);
    expect(worker.stats().refused[EgressRefusal.INTERNAL]).toBe(0);
  });

  it('has no direct fallback when the gate is gone', async () => {
    const dead = await EgressProxy.start(options({ listen: { host: '127.0.0.1', port: 0 } }));
    const upstream = upstreamOf(dead);
    await dead.close();
    const worker = await workerGuard({ upstream });
    const answer = await get(worker, `http://127.0.0.2:${String(originPort)}/page`);
    // 127.0.0.2 is refused by the real rule here; a public name must not be dialed directly either.
    expect(answer.status).toBe(403);
    expect((await connectThrough(worker, 'public.test', originPort)).status).toBe(502);
    expect(localResolve).not.toHaveBeenCalled();
  });

  it('the gate cap counts at the worker: a download over its cap is cut', async () => {
    const overflow = vi.fn();
    const worker = await workerGuard({ maxDownstreamBytes: 10n, onOverflow: overflow });
    await get(worker, `http://public.test:${String(originPort)}/page`).catch(() => null);
    expect(overflow).toHaveBeenCalledTimes(1);
  });

  it('every run of the worker service chains to the injected upstream', async () => {
    const guard = { resolveHost: vi.fn() };
    const service = new EgressProxyService(guard as never, upstreamOf(gate));
    const run = await service.openRun({ maxDownstreamBytes: null });
    const tunnel = await openEgressTunnel(
      parseEgressUpstream(run.url) ?? { host: '', port: 0 },
      { host: '10.0.0.8', port: 443 },
      3000,
    );
    expect(tunnel.status).toBe(403);
    expect(guard.resolveHost).not.toHaveBeenCalled();
    await run.close();
    await service.onModuleDestroy();
  });
});

describe('the highlight-egress gate as the container starts it', () => {
  let gate: EgressProxy;

  beforeAll(async () => {
    gate = await startEgressGate({ host: '127.0.0.1', port: 0 });
  });

  afterAll(() => gate.close());

  it.each([
    ['loopback', '127.0.0.1', 443],
    ['cloud metadata', '169.254.169.254', 80],
    ['a private address', '172.18.0.2', 443],
    ['a datastore port on a public address', '8.8.8.8', 5432],
    ['a name that resolves inside', 'localhost', 443],
  ])('refuses %s with 403', async (_label, host, port) => {
    const target = parseEgressUpstream(gate.url) ?? { host: '', port: 0 };
    expect(await openEgressTunnel(target, { host, port }, 3000)).toEqual({
      socket: null,
      status: 403,
    });
  });
});
