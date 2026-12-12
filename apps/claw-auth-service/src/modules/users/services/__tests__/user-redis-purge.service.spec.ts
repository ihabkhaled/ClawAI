import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRedisPurgeService } from '../user-redis-purge.service';

describe('UserRedisPurgeService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('removes every key family of the user and counts them', async () => {
    const deleteByPrefix = vi.fn().mockResolvedValue(2);
    const service = new UserRedisPurgeService({ deleteByPrefix } as never);

    const removed = await service.purge('user-1');

    expect(deleteByPrefix).toHaveBeenCalledTimes(9);
    for (const call of deleteByPrefix.mock.calls) {
      expect(String(call[0])).toContain('user-1');
    }
    expect(removed).toBe(18);
  });

  it('answers -1 and never throws when Redis fails', async () => {
    const deleteByPrefix = vi.fn().mockRejectedValue(new Error('connection lost'));
    const service = new UserRedisPurgeService({ deleteByPrefix } as never);

    await expect(service.purge('user-1')).resolves.toBe(-1);
  });

  it('gives up when Redis does not answer, so a deletion is never held up', async () => {
    const deleteByPrefix = vi.fn().mockReturnValue(new Promise(() => 0));
    const service = new UserRedisPurgeService({ deleteByPrefix } as never);

    const result = service.purge('user-1');
    await vi.advanceTimersByTimeAsync(3500);

    await expect(result).resolves.toBe(-1);
  });
});
