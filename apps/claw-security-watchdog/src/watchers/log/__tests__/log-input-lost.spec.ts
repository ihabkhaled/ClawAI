import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WatchdogEvent } from '../../../shared/event-bus';
import { start, stop } from '../index';

const { emitted, readable, directories, active, idle } = vi.hoisted(() => ({
  emitted: [] as WatchdogEvent[],
  readable: new Set<string>(),
  directories: new Set<string>(),
  active: vi.fn(),
  idle: vi.fn(),
}));
vi.mock('../../../self-protection/watcher-reporter', () => ({
  reportWatcherActive: active,
  reportWatcherIdle: idle,
}));
vi.mock('../../../shared/event-bus', () => ({
  emitWatchdogEvent: (event: WatchdogEvent) => emitted.push(event),
}));
vi.mock('../tail-file', () => ({ tailFile: async () => ({ stop: () => {} }) }));
vi.mock('node:fs/promises', () => ({
  access: async (filePath: string) => {
    if (!readable.has(filePath)) {
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    }
  },
  stat: async (filePath: string) => ({ isFile: () => !directories.has(filePath) }),
}));

const ACCESS_LOG = '/logs/access.log';

describe('log watcher: a readable input that disappears is a tamper signal', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    emitted.length = 0;
    readable.clear();
    directories.clear();
    active.mockClear();
    idle.mockClear();
    process.env['WATCHDOG_NGINX_ACCESS_LOG_PATHS'] = ACCESS_LOG;
    process.env['WATCHDOG_NGINX_ERROR_LOG_PATHS'] = '/logs/never-error.log';
    process.env['WATCHDOG_OS_AUTH_LOG_PATHS'] = '/logs/never-auth.log';
    process.env['WATCHDOG_APP_LOG_PATHS'] = '';
  });

  afterEach(async () => {
    await stop();
    vi.useRealTimers();
  });

  it('stays quiet for a source never readable, emits once when a readable one is lost', async () => {
    readable.add(ACCESS_LOG);
    await start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(emitted).toHaveLength(0);

    readable.delete(ACCESS_LOG);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatchObject({
      domain: 'log',
      severity: 'suspicious',
      rawEvidence: { kind: 'log-input-lost', lostKinds: ['nginx-access'] },
    });

    await vi.advanceTimersByTimeAsync(60_000);
    expect(emitted).toHaveLength(1);
  });

  it.each([
    ['is a directory (Docker made it for a missing file)', true, 'input-unreadable:os-auth'],
    ['does not exist', false, 'input-missing:os-auth'],
  ])('is not active when the auth log %s', async (_name, isDirectory, reason) => {
    readable.add(ACCESS_LOG);
    if (isDirectory) {
      readable.add('/logs/never-auth.log');
      directories.add('/logs/never-auth.log');
    }
    await start();
    expect(idle).toHaveBeenCalledWith('log', reason, expect.any(String));
    expect(active).not.toHaveBeenCalled();
  });

  it('stays quiet when no input was ever readable', async () => {
    await start();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(emitted).toHaveLength(0);
  });
});
