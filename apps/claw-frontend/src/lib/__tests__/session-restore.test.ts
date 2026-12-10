import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SESSION_RESTORE_RETRY_DELAYS_MS } from '@/constants/auth.constants';
import { startSessionRestore } from '@/lib/session-restore';

const { refreshSession, clearAuthStorage } = vi.hoisted(() => ({
  refreshSession: vi.fn<() => Promise<string | null>>(),
  clearAuthStorage: vi.fn(),
}));

vi.mock('@/lib/session-refresh', () => ({ refreshSession }));
vi.mock('@/utilities/api.utility', () => ({ clearAuthStorage }));

const everyRetry = SESSION_RESTORE_RETRY_DELAYS_MS.reduce((sum, delay) => sum + delay, 0);

describe('startSessionRestore', () => {
  let stop: (() => void) | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    refreshSession.mockReset();
    clearAuthStorage.mockClear();
  });

  afterEach(() => {
    stop?.();
    vi.useRealTimers();
  });

  it('asks once and stops when a token comes back', async () => {
    refreshSession.mockResolvedValue('token');

    stop = startSessionRestore();
    await vi.advanceTimersByTimeAsync(everyRetry);

    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(clearAuthStorage).not.toHaveBeenCalled();
  });

  it('signs out only when the server refuses the session', async () => {
    refreshSession.mockResolvedValue(null);

    stop = startSessionRestore();
    await vi.advanceTimersByTimeAsync(0);

    expect(clearAuthStorage).toHaveBeenCalledTimes(1);
  });

  it('retries a bounded number of times when the server cannot be reached, and stays signed in', async () => {
    refreshSession.mockRejectedValue(new Error('offline'));

    stop = startSessionRestore();
    await vi.advanceTimersByTimeAsync(everyRetry * 10);

    expect(refreshSession).toHaveBeenCalledTimes(SESSION_RESTORE_RETRY_DELAYS_MS.length + 1);
    expect(clearAuthStorage).not.toHaveBeenCalled();
  });

  it.each(['online', 'focus'])('tries again when the browser reports %s', async (eventName) => {
    refreshSession.mockRejectedValue(new Error('offline'));
    stop = startSessionRestore();
    await vi.advanceTimersByTimeAsync(everyRetry * 2);
    refreshSession.mockClear();
    refreshSession.mockResolvedValue('token');

    window.dispatchEvent(new Event(eventName));
    await vi.advanceTimersByTimeAsync(0);

    expect(refreshSession).toHaveBeenCalledTimes(1);
  });

  it('stops retrying once cancelled', async () => {
    refreshSession.mockRejectedValue(new Error('offline'));

    startSessionRestore()();
    await vi.advanceTimersByTimeAsync(everyRetry * 2);
    window.dispatchEvent(new Event('online'));

    expect(refreshSession).toHaveBeenCalledTimes(1);
  });
});
