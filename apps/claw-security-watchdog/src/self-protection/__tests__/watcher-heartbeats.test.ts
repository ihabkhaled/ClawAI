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
