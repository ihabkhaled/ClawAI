import { type Mock, vi } from 'vitest';

import {
  REDIS_THROTTLER_BLOCK_KEY_SUFFIX,
  REDIS_THROTTLER_INCREMENT_LUA,
  REDIS_THROTTLER_KEY_PREFIX,
} from '../redis-throttler-storage.constants';
import { createRedisThrottlerStorage } from '../redis-throttler-storage';

function build(): { evalMock: Mock; storage: ReturnType<typeof createRedisThrottlerStorage> } {
  const evalMock = vi.fn();
  const storage = createRedisThrottlerStorage({ eval: evalMock }, { onRedisError: vi.fn() });
  return { evalMock, storage };
}

describe('createRedisThrottlerStorage (pentest findings 2026-12-05 §1)', () => {
  it('sends the hit set key, the block key, the window and the limit', async () => {
    const { evalMock, storage } = build();
    evalMock.mockResolvedValue([1, 0, 0]);
    await storage.increment('ip:1.2.3.4', 60_000, 2500, 0, 'default');
    const [script, keyCount, hitsKey, blockKey, , ttl, limit, blockDuration] = evalMock.mock
      .calls[0] as unknown[];
    expect(script).toBe(REDIS_THROTTLER_INCREMENT_LUA);
    expect(keyCount).toBe(2);
    expect(hitsKey).toBe(`${REDIS_THROTTLER_KEY_PREFIX}default:ip:1.2.3.4`);
    expect(blockKey).toBe(`${hitsKey}${REDIS_THROTTLER_BLOCK_KEY_SUFFIX}`);
    expect(ttl).toBe('60000');
    expect(limit).toBe('2500');
    expect(blockDuration).toBe('0');
  });

  it('reports an allowed hit under the limit', async () => {
    const { evalMock, storage } = build();
    evalMock.mockResolvedValue([5, 0, 0]);
    const record = await storage.increment('ip:1.2.3.4', 60_000, 2500, 0, 'default');
    expect(record).toEqual({
      totalHits: 5,
      timeToExpire: 60,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
  });

  it('reports a blocked hit once the script says the window is full', async () => {
    const { evalMock, storage } = build();
    evalMock.mockResolvedValue([2501, 1, 60_000]);
    const record = await storage.increment('ip:1.2.3.4', 60_000, 2500, 0, 'default');
    expect(record).toEqual({
      totalHits: 2501,
      timeToExpire: 60,
      isBlocked: true,
      timeToBlockExpire: 60,
    });
  });

  it('fails OPEN (allows the request) when Redis is unreachable', async () => {
    const { evalMock, storage } = build();
    evalMock.mockRejectedValue(new Error('redis down'));
    const record = await storage.increment('ip:1.2.3.4', 60_000, 2500, 0, 'default');
    expect(record.isBlocked).toBe(false);
    expect(record.totalHits).toBeGreaterThan(0);
  });

  it('calls the error hook with the key when Redis is unreachable', async () => {
    const evalMock = vi.fn().mockRejectedValue(new Error('redis down'));
    const onRedisError = vi.fn();
    const storage = createRedisThrottlerStorage({ eval: evalMock }, { onRedisError });
    await storage.increment('ip:1.2.3.4', 60_000, 2500, 0, 'default');
    expect(onRedisError).toHaveBeenCalledWith(expect.any(Error), 'ip:1.2.3.4');
  });
});
