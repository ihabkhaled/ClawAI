import { describe, expect, it, vi } from 'vitest';

import { FeatureUsageRepository } from '../feature-usage.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

function build() {
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const findMany = vi.fn().mockResolvedValue([]);
  const repository = new FeatureUsageRepository(
    prismaDouble({
      featureUsageRecord: { updateMany, findMany },
    }),
  );
  return { repository, updateMany, findMany };
}

describe('FeatureUsageRepository: how a try ended (ADR-319)', () => {
  it('keeps the end code and marks the refund owed when the end is our fault', async () => {
    const { repository, updateMany } = build();

    await repository.release('h1', { code: 'SCAN_REFUSED' });

    expect(updateMany.mock.calls[0]?.[0].data).toMatchObject({
      releaseReason: null,
      releaseCode: 'SCAN_REFUSED',
      tryRefundState: 'PENDING',
    });
  });

  it('keeps the daily slot count of a failure: a failure with a code still has no reason', async () => {
    const { repository, updateMany } = build();

    await repository.release('h1', { code: 'ENGINE_UNAVAILABLE' });

    expect(updateMany.mock.calls[0]?.[0].data.releaseReason).toBeNull();
  });

  it('owes nothing for a stop, a hand-over or a failure with no code', async () => {
    const { repository, updateMany } = build();

    await repository.release('h1', { reason: 'CANCELLED' as never });
    await repository.release('h2', { reason: 'HANDED_OVER' as never });
    await repository.release('h3', {});
    await repository.release('h4', { code: 'SOURCE_CORRUPT' });

    for (const call of updateMany.mock.calls) {
      expect(call[0].data.tryRefundState).toBeNull();
    }
    expect(updateMany.mock.calls[0]?.[0].data.releaseCode).toBe('CANCELLED');
  });

  it('marks a slot freed as abandoned as owed, since our service lost the run', async () => {
    const { repository, updateMany } = build();

    await repository.releaseReservedBefore({
      userId: 'u1',
      feature: 'FILE_GENERATION' as never,
      reservedBefore: new Date(),
    });

    expect(updateMany.mock.calls[0]?.[0].data).toMatchObject({
      releaseCode: 'ABANDONED',
      tryRefundState: 'PENDING',
    });
  });

  it('finds only the slots of the exact turn', async () => {
    const { repository, findMany } = build();
    findMany.mockResolvedValue([
      { requestId: 'file:m1:0:0' },
      { requestId: 'file:m1:1:0' },
      { requestId: 'file:m1:0:1' },
      { requestId: 'file:m1:0:10' },
    ]);

    const rows = await repository.findTurnHolds('u1', {
      userMessageId: 'm1',
      regenerateCounter: 0,
    });

    expect(rows.map((row) => row.requestId)).toEqual(['file:m1:0:0', 'file:m1:1:0']);
    expect(findMany.mock.calls[0]?.[0].where.userId).toBe('u1');
  });

  it('counts a turn with two files once toward the hourly limit', async () => {
    const tx = {
      $executeRaw: vi.fn(),
      featureUsageRecord: {
        count: vi.fn().mockResolvedValue(0),
        findMany: vi
          .fn()
          .mockResolvedValue([
            { requestId: 'file:m1:0:0' },
            { requestId: 'file:m1:1:0' },
            { requestId: 'file:m2:0:0' },
          ]),
        updateMany: vi.fn(),
      },
    };
    const repository = new FeatureUsageRepository(
      prismaDouble({
        $transaction: (run: (client: unknown) => unknown) => run(tx),
      }),
    );
    const claim = (limit: number) =>
      repository.claimTryRefundPlace({ userId: 'u1', ids: ['h9'], since: new Date(), limit });

    await expect(claim(2)).resolves.toBe('over');
    expect(tx.featureUsageRecord.updateMany).not.toHaveBeenCalled();
    await expect(claim(3)).resolves.toBe('claimed');
    expect(tx.featureUsageRecord.updateMany).toHaveBeenCalledTimes(1);
  });
});
