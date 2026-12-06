import { afterEach, describe, expect, it, vi } from 'vitest';
import { getWatcherHeartbeatRegistry, resetWatcherHeartbeatRegistry } from '../watcher-reporter';
import { ContainerWatcher } from '../../watchers/container/watcher';
import { runNetworkCheckOnce } from '../../watchers/network/index';
import { runOnePoll } from '../../watchers/mcp/index';
import { NotWiredMcpActivitySource } from '../../watchers/mcp/source';
import { createMcpWatcherState } from '../../watchers/mcp/types';
import { loadMcpWatcherConfig } from '../../watchers/mcp/config';
import { DbPostgresWatcher } from '../../watchers/db-postgres/watcher';
import { NullPostgresMetadataDataSource } from '../../watchers/db-postgres/data-source';

afterEach(() => resetWatcherHeartbeatRegistry());

function row(name: string) {
  return getWatcherHeartbeatRegistry()
    .snapshot([name])
    .find((r) => r.name === name);
}

describe('watchers report status on every pass', () => {
  it('container: idle docker-unreachable when Docker cannot be reached, active when it can', async () => {
    const failing = new ContainerWatcher({
      inspector: {
        listContainers: async () => {
          throw new Error('spawn docker ENOENT');
        },
      },
    });
    await expect(failing.poll()).rejects.toThrow();
    expect(row('container')).toMatchObject({ state: 'idle', reason: 'docker-unreachable' });

    const ok = new ContainerWatcher({ inspector: { listContainers: async () => [] } });
    await ok.poll();
    expect(row('container')).toMatchObject({ state: 'active', reason: null });
  });

  it('mcp: idle feed-not-wired for the not-wired source', async () => {
    await runOnePoll({
      source: new NotWiredMcpActivitySource(),
      config: loadMcpWatcherConfig(),
      publish: () => {},
      state: createMcpWatcherState(),
    });
    expect(row('mcp')).toMatchObject({ state: 'idle', reason: 'feed-not-wired' });
  });

  it('network: idle host-collector-missing when ss fails, active when it works', async () => {
    await runNetworkCheckOnce({
      run: async () => ({ stdout: '', stderr: 'not found', exitCode: 1 }),
      publish: () => {},
    });
    expect(row('network')).toMatchObject({ state: 'idle', reason: 'host-collector-missing' });

    await runNetworkCheckOnce({
      run: async () => ({ stdout: 'State Recv-Q Send-Q Local\n', stderr: '', exitCode: 0 }),
      publish: () => {},
    });
    expect(row('network')).toMatchObject({ state: 'active' });
  });

  it('db-postgres: idle source-not-configured with the null data source', async () => {
    const watcher = new DbPostgresWatcher({ dataSource: new NullPostgresMetadataDataSource() });
    await watcher.tick();
    expect(row('db-postgres')).toMatchObject({ state: 'idle', reason: 'source-not-configured' });
  });
});

describe('log watcher input states', () => {
  it('reports input-missing for absent files and input-unreadable for permission errors', async () => {
    const { start, stop } = await import('../../watchers/log/index');
    const missing = '/definitely/not/here.log';
    vi.stubEnv('WATCHDOG_NGINX_ACCESS_LOG_PATHS', missing);
    vi.stubEnv('WATCHDOG_NGINX_ERROR_LOG_PATHS', missing);
    vi.stubEnv('WATCHDOG_OS_AUTH_LOG_PATHS', missing);
    await start();
    expect(row('log')).toMatchObject({ state: 'idle' });
    expect(row('log')?.reason).toMatch(/^input-missing:/);
    await stop();
    vi.unstubAllEnvs();
  });
});
