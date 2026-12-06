import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WatchdogEvent } from '../../../shared/event-bus';
import { start, stop } from '../index';

const { emitted, readable } = vi.hoisted(() => ({
  emitted: [] as WatchdogEvent[],
  readable: new Set<string>(),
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
}));

const ACCESS_LOG = '/logs/access.log';

describe('log watcher: a readable input that disappears is a tamper signal', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    emitted.length = 0;
    readable.clear();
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

  it('stays quiet when no input was ever readable', async () => {
    await start();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(emitted).toHaveLength(0);
  });
});
