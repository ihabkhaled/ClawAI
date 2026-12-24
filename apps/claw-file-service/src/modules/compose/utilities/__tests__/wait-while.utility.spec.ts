import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { waitWhile } from '../wait-while.utility';

describe('waitWhile', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns at once when nothing is busy', async () => {
    await expect(waitWhile(() => false, 1000, 100, new AbortController().signal)).resolves.toBe(
      true,
    );
  });

  it('waits until the work is over', async () => {
    let busy = true;
    const waited = waitWhile(() => busy, 10_000, 100, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(300);
    busy = false;
    await vi.advanceTimersByTimeAsync(100);
    await expect(waited).resolves.toBe(true);
  });

  it('stops at the limit while work is still going', async () => {
    const waited = waitWhile(() => true, 1000, 100, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(1100);
    await expect(waited).resolves.toBe(false);
  });

  it('stops when the caller leaves', async () => {
    const controller = new AbortController();
    const waited = waitWhile(() => true, 60_000, 100, controller.signal);
    await vi.advanceTimersByTimeAsync(150);
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    await expect(waited).resolves.toBe(false);
  });

  it('never waits when the limit is zero', async () => {
    await expect(waitWhile(() => true, 0, 100, new AbortController().signal)).resolves.toBe(false);
  });
});
