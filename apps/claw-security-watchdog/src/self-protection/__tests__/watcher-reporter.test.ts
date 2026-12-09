import { afterEach, describe, expect, it } from 'vitest';
import {
  getWatcherSnapshot,
  reportWatcherActive,
  reportWatcherHeartbeat,
  reportWatcherIdle,
  resetWatcherHeartbeatRegistry,
} from '../watcher-reporter';

afterEach(() => resetWatcherHeartbeatRegistry());

describe('watcher reporter', () => {
  it('serves the shared snapshot for the twelve dashboard domains', () => {
    reportWatcherActive('log');
    reportWatcherIdle('container', 'docker-unreachable', 'Docker is not reachable.');
    reportWatcherHeartbeat('network');
    const rows = getWatcherSnapshot();
    expect(rows.map((r) => r.domain).sort()).toEqual(
      [
        'cert',
        'container',
        'db-mongo',
        'db-postgres',
        'db-redis',
        'fail2ban',
        'host',
        'log',
        'mcp',
        'network',
        'nginx',
        'vuln',
      ].sort(),
    );
    const byDomain = Object.fromEntries(rows.map((r) => [r.domain, r]));
    expect(byDomain.log?.state).toBe('active');
    expect(byDomain.container).toMatchObject({ state: 'idle', reason: 'docker-unreachable' });
    expect(byDomain.network?.state).toBe('active');
    // Never reported, but still inside the startup grace: not silenced.
    expect(byDomain.mcp?.state).toBe('idle');
  });
});
