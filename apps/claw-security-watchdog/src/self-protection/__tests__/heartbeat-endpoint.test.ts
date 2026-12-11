import { describe, expect, it } from 'vitest';
import { InMemoryHashChainStore } from '../hash-chain';
import { WatcherHeartbeatRegistry } from '../watcher-heartbeats';
import { SelfRequestThrottle } from '../self-throttle';
import {
  createHeartbeatRequestHandler,
  createPublicCheckHandler,
  getHeartbeatHealth,
} from '../heartbeat-endpoint';
import type { HashChainEntry } from '../types';

function makeHealthyDeps(now: Date) {
  const chainStore = new InMemoryHashChainStore();
  const heartbeatRegistry = new WatcherHeartbeatRegistry({ maxSilenceMs: 60_000, now: () => now });
  heartbeatRegistry.recordHeartbeat('log', now);
  heartbeatRegistry.recordHeartbeat('network', now);
  return { chainStore, heartbeatRegistry, expectedWatchers: ['log', 'network'], now: () => now };
}

class FakeResponse {
  statusCode: number | undefined;
  body: unknown;

  status(code: number): this {
    this.statusCode = code;
    return this;
  }

  json(body: unknown): void {
    this.body = body;
  }
}

describe('getHeartbeatHealth', () => {
  it('reports healthy when the chain is intact and every watcher is heartbeating', async () => {
    const now = new Date('2026-12-05T00:00:00.000Z');
    const deps = makeHealthyDeps(now);
    await deps.chainStore.appendEntry('watchdog-event', { summary: 'ok' }, now);

    const health = await getHeartbeatHealth(deps);
    expect(health.healthy).toBe(true);
    expect(health.reason).toBeUndefined();
    expect(health.chain.valid).toBe(true);
  });

  it('reports unhealthy, with a reason, when the chain is broken', async () => {
    const now = new Date('2026-12-05T00:00:00.000Z');
    const deps = makeHealthyDeps(now);
    await deps.chainStore.appendEntry('watchdog-event', { summary: 'first' }, now);
    await deps.chainStore.appendEntry('watchdog-event', { summary: 'second' }, now);

    const entries = await deps.chainStore.listEntries();
    const [first, second] = entries as [HashChainEntry, HashChainEntry];
    const tamperedEntries: HashChainEntry[] = [
      { ...first, payload: { summary: 'TAMPERED' } },
      second,
    ];

    const brokenChainStore = {
      listEntries: async (): Promise<HashChainEntry[]> => tamperedEntries,
      appendEntry: deps.chainStore.appendEntry.bind(deps.chainStore),
      countEntries: deps.chainStore.countEntries.bind(deps.chainStore),
    };

    const health = await getHeartbeatHealth({ ...deps, chainStore: brokenChainStore });
    expect(health.healthy).toBe(false);
    expect(health.reason).toMatch(/hash chain integrity/i);
    expect(health.chain.valid).toBe(false);
  });

  it('reports unhealthy, with a reason, when a watcher has gone silent', async () => {
    const now = new Date('2026-12-05T00:00:00.000Z');
    const chainStore = new InMemoryHashChainStore();
    await chainStore.appendEntry('watchdog-event', { summary: 'ok' }, now);
    const heartbeatRegistry = new WatcherHeartbeatRegistry({
      maxSilenceMs: 60_000,
      now: () => now,
    });
    heartbeatRegistry.recordHeartbeat('log', now);
    // 'network' never heartbeats.

    const health = await getHeartbeatHealth({
      chainStore,
      heartbeatRegistry,
      expectedWatchers: ['log', 'network'],
      now: () => now,
    });

    expect(health.healthy).toBe(false);
    expect(health.reason).toMatch(/network/);
  });
});

describe('createHeartbeatRequestHandler', () => {
  it('responds 200 when healthy', async () => {
    const now = new Date('2026-12-05T00:00:00.000Z');
    const deps = makeHealthyDeps(now);
    await deps.chainStore.appendEntry('watchdog-event', { summary: 'ok' }, now);

    const handler = createHeartbeatRequestHandler(deps);
    const res = new FakeResponse();
    await handler({ ip: '1.2.3.4' }, res);

    expect(res.statusCode).toBe(200);
    expect((res.body as { healthy: boolean }).healthy).toBe(true);
  });

  it('responds 503 when unhealthy', async () => {
    const now = new Date('2026-12-05T00:00:00.000Z');
    const chainStore = new InMemoryHashChainStore();
    const heartbeatRegistry = new WatcherHeartbeatRegistry({
      maxSilenceMs: 60_000,
      now: () => now,
    });
    // No heartbeats recorded at all -> silenced.
    const handler = createHeartbeatRequestHandler({
      chainStore,
      heartbeatRegistry,
      expectedWatchers: ['log'],
      now: () => now,
    });

    const res = new FakeResponse();
    await handler({ ip: '1.2.3.4' }, res);

    expect(res.statusCode).toBe(503);
    expect((res.body as { healthy: boolean }).healthy).toBe(false);
  });

  it('responds 429 and skips health computation once the self-throttle limit is hit', async () => {
    const now = new Date('2026-12-05T00:00:00.000Z');
    const deps = makeHealthyDeps(now);
    const throttle = new SelfRequestThrottle({ windowMs: 60_000, maxRequestsPerWindow: 1 });
    const handler = createHeartbeatRequestHandler(deps, throttle);

    const first = new FakeResponse();
    await handler({ ip: '9.9.9.9' }, first);
    expect(first.statusCode).toBe(200);

    const second = new FakeResponse();
    await handler({ ip: '9.9.9.9' }, second);
    expect(second.statusCode).toBe(429);
    expect((second.body as { reason: string }).reason).toMatch(/rate-limited/i);
  });
});

describe('createHeartbeatRequestHandler silencing events', () => {
  it('emits one silencing event for a silenced watcher across repeated checks', async () => {
    const now = new Date('2026-12-05T00:00:00.000Z');
    const emitted: unknown[] = [];
    const chainStore = new InMemoryHashChainStore();
    const handler = createHeartbeatRequestHandler({
      chainStore,
      heartbeatRegistry: new WatcherHeartbeatRegistry({ maxSilenceMs: 60_000, now: () => now }),
      expectedWatchers: ['log'],
      emitSilencingEvents: true,
      emit: (e) => emitted.push(e),
      now: () => now,
    });
    for (let i = 0; i < 5; i += 1) await handler({ ip: '1.2.3.4' }, new FakeResponse());
    expect(emitted).toHaveLength(1);
  });

  it('does not report an idle watcher that keeps heartbeating as silenced', async () => {
    const now = new Date('2026-12-05T00:00:00.000Z');
    const emitted: unknown[] = [];
    const registry = new WatcherHeartbeatRegistry({ maxSilenceMs: 60_000, now: () => now });
    registry.recordHeartbeat('mcp', now);
    registry.setStatus('mcp', { state: 'idle', reason: 'feed-not-wired', message: 'No feed.' });
    const health = await getHeartbeatHealth({
      chainStore: new InMemoryHashChainStore(),
      heartbeatRegistry: registry,
      expectedWatchers: ['mcp'],
      emitSilencingEvents: true,
      emit: (e) => emitted.push(e),
      now: () => now,
    });
    expect(health.healthy).toBe(true);
    expect(emitted).toHaveLength(0);
  });
});

describe('createPublicCheckHandler', () => {
  const now = new Date('2026-12-05T00:00:00.000Z');
  const throttle = (max = 10): SelfRequestThrottle =>
    new SelfRequestThrottle({ windowMs: 60_000, maxRequestsPerWindow: max });

  it('says only ok for a healthy watchdog', async () => {
    const deps = makeHealthyDeps(now);
    const response = new FakeResponse();

    await createPublicCheckHandler(() => getHeartbeatHealth(deps), throttle())({}, response);

    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({ ok: true });
  });

  it('says only not ok when a watcher is silent: no name, no reason', async () => {
    const deps = { ...makeHealthyDeps(now), expectedWatchers: ['log', 'secret-watcher-name'] };
    const response = new FakeResponse();

    await createPublicCheckHandler(() => getHeartbeatHealth(deps), throttle())({}, response);

    expect(response.statusCode).toBe(503);
    expect(response.body).toEqual({ ok: false });
  });

  it('says not ok, without the error, when the health cannot be read', async () => {
    const response = new FakeResponse();

    await createPublicCheckHandler(async () => {
      throw new Error('internal host database.internal is down');
    }, throttle())({}, response);

    expect(response.statusCode).toBe(503);
    expect(response.body).toEqual({ ok: false });
  });

  it('stops reading health for a caller over its limit', async () => {
    let reads = 0;
    const handler = createPublicCheckHandler(async () => {
      reads += 1;
      return getHeartbeatHealth(makeHealthyDeps(now));
    }, throttle(2));
    const response = new FakeResponse();

    for (let index = 0; index < 5; index += 1) await handler({ ip: '1.2.3.4' }, response);

    expect(response.statusCode).toBe(429);
    expect(response.body).toEqual({ ok: false });
    expect(reads).toBe(2);
  });
});
