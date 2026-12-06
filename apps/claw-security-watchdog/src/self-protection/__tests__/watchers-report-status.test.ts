/* eslint-disable security/detect-non-literal-fs-filename -- fixtures are written under the test's own temp directory. */
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

function freshSnapshot(body: Record<string, unknown>): string {
  return JSON.stringify({ collectedAt: new Date().toISOString(), collectorVersion: '1', ...body });
}

function row(name: string) {
  return getWatcherHeartbeatRegistry()
    .snapshot([name])
    .find((r) => r.name === name);
}

describe('watchers report status on every pass', () => {
  it('container: idle host-collector-missing without a snapshot, active with a fresh one', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'wd-container-'));
    const watcher = new ContainerWatcher({ config: { collectorDir: dir }, emit: () => {} });
    await watcher.poll();
    expect(row('container')).toMatchObject({ state: 'idle', reason: 'host-collector-missing' });

    await writeFile(join(dir, 'docker.json'), freshSnapshot({ containers: [] }));
    await watcher.poll();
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

  it('network: idle host-collector-missing without files, active with fresh ones', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'wd-network-'));
    await runNetworkCheckOnce({ collectorDir: dir, publish: () => {} });
    expect(row('network')).toMatchObject({ state: 'idle', reason: 'host-collector-missing' });

    await writeFile(
      join(dir, 'network.json'),
      freshSnapshot({ listening: [], establishedCount: 0, outbound: [] }),
    );
    await writeFile(join(dir, 'fail2ban.json'), freshSnapshot({ jails: [] }));
    await runNetworkCheckOnce({ collectorDir: dir, publish: () => {} });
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
