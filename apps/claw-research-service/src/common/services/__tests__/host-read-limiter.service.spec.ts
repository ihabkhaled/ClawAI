import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  USER_LINK_HOST_MAX_READS,
  USER_LINK_HOST_MAX_WAIT_MS,
  USER_LINK_HOST_WINDOW_MS,
} from '../../constants/user-link-read.constants';
import { HostReadLimiterService } from '../host-read-limiter.service';

/** One Redis shared by every replica: a fixed window per key. */
const sharedRedis = () => {
  const windows = new Map<string, { count: number; endsAt: number }>();
  return {
    countInWindowBounded: vi.fn((key: string, windowMs: number) => {
      const now = Date.now();
      let window = windows.get(key);
      if (window === undefined || window.endsAt <= now) {
        window = { count: 0, endsAt: now + windowMs };
        windows.set(key, window);
      }
      window.count += 1;
      return Promise.resolve({ count: window.count, resetInMs: window.endsAt - now });
    }),
  };
};

const limiterOn = (redis: unknown): HostReadLimiterService =>
  new HostReadLimiterService(redis as never);

describe('HostReadLimiterService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const fill = async (limiter: HostReadLimiterService, url: string): Promise<void> => {
    for (let read = 0; read < USER_LINK_HOST_MAX_READS; read += 1) {
      expect(await limiter.takeTurn(url)).toBe(true);
    }
  };

  it('holds one limit across replicas, with www counted as the same site', async () => {
    const redis = sharedRedis();
    await fill(limiterOn(redis), 'https://www.example.com/a');
    const other = limiterOn(redis).takeTurn('https://example.com/b');
    await vi.advanceTimersByTimeAsync(0);
    await expect(other).resolves.toBe(false);
  });

  it('does not make one site wait for another', async () => {
    const limiter = limiterOn(sharedRedis());
    await fill(limiter, 'https://example.com/a');
    await expect(limiter.takeTurn('https://example.org/a')).resolves.toBe(true);
  });

  it('waits out a window that ends soon', async () => {
    const limiter = limiterOn(sharedRedis());
    await fill(limiter, 'https://example.com/a');
    await vi.advanceTimersByTimeAsync(USER_LINK_HOST_WINDOW_MS - 1000);
    const waited = limiter.takeTurn('https://example.com/a');
    await vi.advanceTimersByTimeAsync(1100);
    await expect(waited).resolves.toBe(true);
  });

  it('with Redis down it still spaces its own reads, then answers busy', async () => {
    const limiter = limiterOn({
      countInWindowBounded: vi.fn().mockRejectedValue(new Error('down')),
    });
    const spacing = USER_LINK_HOST_WINDOW_MS / USER_LINK_HOST_MAX_READS;
    const turns = Array.from({ length: USER_LINK_HOST_MAX_WAIT_MS / spacing + 3 }, () =>
      limiter.takeTurn('https://example.com/a'),
    );
    await vi.advanceTimersByTimeAsync(USER_LINK_HOST_MAX_WAIT_MS + spacing);
    const results = await Promise.all(turns);
    expect(results.filter(Boolean)).toHaveLength(USER_LINK_HOST_MAX_WAIT_MS / spacing + 1);
    expect(results.at(-1)).toBe(false);
  });
});
