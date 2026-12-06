import { describe, expect, it } from 'vitest';
import { WatcherHeartbeatRegistry } from '../watcher-heartbeats';

describe('WatcherHeartbeatRegistry', () => {
  it('treats a watcher that has never heartbeated as silenced', () => {
    const registry = new WatcherHeartbeatRegistry({ maxSilenceMs: 60_000 });
    expect(registry.isSilenced('log-watcher')).toBe(true);
    expect(registry.getSilencedWatchers(['log-watcher'])).toEqual(['log-watcher']);
  });

  it('is not silenced right after a heartbeat', () => {
    let now = new Date('2026-12-05T00:00:00.000Z');
    const registry = new WatcherHeartbeatRegistry({ maxSilenceMs: 60_000, now: () => now });
    registry.recordHeartbeat('log-watcher');
    expect(registry.isSilenced('log-watcher')).toBe(false);

    now = new Date(now.getTime() + 30_000);
    expect(registry.isSilenced('log-watcher')).toBe(false);
  });

  it('becomes silenced once maxSilenceMs elapses since the last heartbeat', () => {
    let now = new Date('2026-12-05T00:00:00.000Z');
    const registry = new WatcherHeartbeatRegistry({ maxSilenceMs: 60_000, now: () => now });
    registry.recordHeartbeat('log-watcher');

    now = new Date(now.getTime() + 60_001);
    expect(registry.isSilenced('log-watcher')).toBe(true);
    expect(registry.getSilencedWatchers(['log-watcher', 'network-watcher'])).toEqual([
      'log-watcher',
      'network-watcher',
    ]);
  });

  it('reports per-watcher status for every expected watcher', () => {
    const now = new Date('2026-12-05T00:00:00.000Z');
    const registry = new WatcherHeartbeatRegistry({ maxSilenceMs: 60_000, now: () => now });
    registry.recordHeartbeat('log-watcher', now);

    const status = registry.getStatus(['log-watcher', 'network-watcher']);
    expect(status).toEqual([
      { name: 'log-watcher', lastHeartbeatAt: now, silenced: false },
      { name: 'network-watcher', lastHeartbeatAt: null, silenced: true },
    ]);
  });
});

describe('WatcherHeartbeatRegistry snapshot', () => {
  const start = new Date('2026-12-06T00:00:00.000Z');

  it('reports active, idle and silenced watchers with their domains', () => {
    let now = start;
    const registry = new WatcherHeartbeatRegistry({ maxSilenceMs: 60_000, now: () => now });
    registry.recordHeartbeat('log');
    registry.setStatus('log', { state: 'active', reason: null, message: 'Reading logs.' });
    registry.recordHeartbeat('container');
    registry.setStatus('container', {
      state: 'idle',
      reason: 'docker-unreachable',
      message: 'Docker is not reachable.',
    });
    registry.recordHeartbeat('network');
    now = new Date(start.getTime() + 61_000);
    registry.recordHeartbeat('log');
    registry.recordHeartbeat('container');

    const rows = registry.snapshot(['log', 'container', 'network', 'db-redis-mongo']);
    const byDomain = Object.fromEntries(rows.map((r) => [r.domain, r]));
    expect(byDomain.log).toMatchObject({ state: 'active', reason: null });
    expect(byDomain.container).toMatchObject({ state: 'idle', reason: 'docker-unreachable' });
    expect(byDomain.network).toMatchObject({ state: 'silenced', reason: 'heartbeat-stale' });
    expect(byDomain['db-redis']).toMatchObject({ name: 'db-redis-mongo', state: 'silenced' });
    expect(byDomain['db-mongo']).toMatchObject({ reason: 'never-reported' });
    expect(rows).toHaveLength(5);
  });

  it('an idle watcher that stops heartbeating becomes silenced', () => {
    let now = start;
    const registry = new WatcherHeartbeatRegistry({ maxSilenceMs: 60_000, now: () => now });
    registry.recordHeartbeat('mcp');
    registry.setStatus('mcp', { state: 'idle', reason: 'feed-not-wired', message: 'No feed.' });
    now = new Date(start.getTime() + 61_000);
    expect(registry.snapshot(['mcp'])[0]).toMatchObject({ state: 'silenced' });
  });

  it('gives a never-reported watcher the startup grace, then silences it', () => {
    let now = start;
    const registry = new WatcherHeartbeatRegistry({
      maxSilenceMs: 60_000,
      startupGraceMs: 120_000,
      now: () => now,
    });
    expect(registry.isSilenced('log')).toBe(false);
    expect(registry.snapshot(['log'])[0]).toMatchObject({ state: 'idle', reason: 'starting' });
    now = new Date(start.getTime() + 120_001);
    expect(registry.isSilenced('log')).toBe(true);
    expect(registry.snapshot(['log'])[0]).toMatchObject({ reason: 'never-reported' });
  });
});
