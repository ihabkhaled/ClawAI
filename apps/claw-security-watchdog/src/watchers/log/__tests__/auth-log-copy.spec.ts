import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WatchdogEvent } from '../../../shared/event-bus';
import { start, stop } from '../index';

const { emitted, modifiedAt, active, idle } = vi.hoisted(() => ({
  emitted: [] as WatchdogEvent[],
  /** Readable files and when each was last written. */
  modifiedAt: new Map<string, number>(),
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
    if (!modifiedAt.has(filePath)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
  },
  stat: async (filePath: string) => ({
    isFile: () => true,
    mtimeMs: modifiedAt.get(filePath) ?? 0,
  }),
}));

const ACCESS_LOG = '/logs/access.log';
const COPY = '/host-collector/auth.log';

/**
 * Production reads the host sign-in log as a copy the host collector keeps (a single-file mount of
 * the original went blind at every logrotate). The collector touches the copy on every good pass.
 */
describe('log watcher: the collector copy of the sign-in log', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
    emitted.length = 0;
    modifiedAt.clear();
    active.mockClear();
    idle.mockClear();
    process.env['WATCHDOG_NGINX_ACCESS_LOG_PATHS'] = ACCESS_LOG;
    process.env['WATCHDOG_NGINX_ERROR_LOG_PATHS'] = ACCESS_LOG;
    process.env['WATCHDOG_OS_AUTH_LOG_PATHS'] = COPY;
    process.env['WATCHDOG_APP_LOG_PATHS'] = '';
    delete process.env['WATCHDOG_HOST_COLLECTOR_DIR'];
    modifiedAt.set(ACCESS_LOG, Date.now());
  });

  afterEach(async () => {
    await stop();
    vi.useRealTimers();
  });

  it('is active while the copy is fresh', async () => {
    modifiedAt.set(COPY, Date.now() - 30_000);
    await start();
    expect(active).toHaveBeenCalledWith('log', expect.any(String));
    expect(idle).not.toHaveBeenCalled();
  });

  it('says the collector is stale, and raises the lost input once, when the copy stops being touched', async () => {
    modifiedAt.set(COPY, Date.now());
    await start();
    expect(idle).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(180_000);

    expect(idle).toHaveBeenCalledWith('log', 'host-collector-stale', expect.any(String));
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatchObject({
      severity: 'suspicious',
      rawEvidence: { kind: 'log-input-lost', lostKinds: ['os-auth'] },
    });
  });

  it('is not active when the collector has never written the copy', async () => {
    await start();
    expect(idle).toHaveBeenCalledWith('log', 'input-missing:os-auth', expect.any(String));
    expect(active).not.toHaveBeenCalled();
  });

  it('does not call a quiet log outside the collector directory stale', async () => {
    process.env['WATCHDOG_OS_AUTH_LOG_PATHS'] = '/var/log/auth.log';
    modifiedAt.set('/var/log/auth.log', Date.now() - 3_600_000);
    await start();
    expect(active).toHaveBeenCalled();
    expect(idle).not.toHaveBeenCalled();
  });
});
