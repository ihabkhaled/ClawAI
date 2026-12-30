import { Logger } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchTopUpSweeperService } from '../services/deep-research-top-up-sweeper.service';

const topUp = (id: string) => ({
  id,
  creditRequestId: `charge-${id}`,
  admission: { userId: 'u1', requestId: 'job-1', createdAt: new Date('2026-12-30T00:00:00Z') },
});

describe('the sweep of refused top-ups', () => {
  const redis = { acquireLock: vi.fn(), releaseLock: vi.fn() };
  const extensions = { listUnchecked: vi.fn(), markChecked: vi.fn() };
  const credit = { refund: vi.fn() };
  const sweeper = new DeepResearchTopUpSweeperService(
    redis as never,
    extensions as never,
    credit as never,
    { get: ({ default: value }: { default: unknown }) => value } as never,
  );

  beforeEach(() => {
    vi.resetAllMocks();
    Logger.overrideLogger(false);
    redis.acquireLock.mockResolvedValue(true);
    redis.releaseLock.mockResolvedValue(true);
    extensions.listUnchecked.mockResolvedValue([topUp('a'), topUp('b')]);
    credit.refund.mockResolvedValue({ pending: false, refundedMicroUsd: 0n });
  });

  it('gives back each charge once and never looks at it again', async () => {
    await sweeper.sweep();
    expect(credit.refund.mock.calls.map(([ask]) => ask.creditRequestId)).toEqual([
      'charge-a',
      'charge-b',
    ]);
    expect(extensions.markChecked.mock.calls.map(([id]) => id)).toEqual(['a', 'b']);
    expect(redis.releaseLock).toHaveBeenCalledOnce();
  });

  it('comes back to one whose hold is still open, and to one that failed; the others go on', async () => {
    extensions.listUnchecked.mockResolvedValue([topUp('open'), topUp('broken'), topUp('fine')]);
    credit.refund
      .mockResolvedValueOnce({ pending: true, refundedMicroUsd: 0n })
      .mockRejectedValueOnce(new Error('database is gone'));
    await sweeper.sweep();
    expect(extensions.markChecked.mock.calls.map(([id]) => id)).toEqual(['fine']);
  });

  it('does nothing while another replica holds the lock, and never throws', async () => {
    redis.acquireLock.mockResolvedValue(false);
    await sweeper.sweep();
    expect(extensions.listUnchecked).not.toHaveBeenCalled();
    expect(redis.releaseLock).not.toHaveBeenCalled();
    redis.acquireLock.mockRejectedValue(new Error('redis is down'));
    await expect(sweeper.sweep()).resolves.toBeUndefined();
  });

  it('waits until no hold of a slow charge can be open any more', async () => {
    const now = new Date('2026-12-30T12:00:00Z');
    await sweeper.refundRefused(now);
    // 60 s until a top-up counts as dead (the setting), then the 15 minutes a hold can live.
    expect(extensions.listUnchecked).toHaveBeenCalledWith(
      new Date('2026-12-30T11:44:00Z'),
      expect.any(Number),
    );
  });
});
