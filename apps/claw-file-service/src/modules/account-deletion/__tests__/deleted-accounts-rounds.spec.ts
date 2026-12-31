// Auth publishes the same user.deleted event again at +1h and +24h (round 1 and 2). The record must
// take a repeated event for the same user without error, change nothing while the deletion is open,
// and open a completed one again for one more pass, for that user only.

import { vi } from 'vitest';
import { accountHash } from '../../../common/utilities/account-lock.utility';
import { DeletedAccountsRepository } from '../repositories/deleted-accounts.repository';
import { userDeletedEventSchema } from '../schemas/user-deleted-event.schema';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const EVENT = { eventId: 'evt-1', userId: 'user-gone', deletedAt: '2026-12-03T10:00:00.000Z' };

const build = (created: number, reopened = 0) => {
  const transaction = {
    $queryRaw: vi.fn(async () => 1),
    deletedAccount: {
      createMany: vi.fn(async () => ({ count: created })),
      updateMany: vi.fn(async () => ({ count: reopened })),
    },
  };
  const prisma = {
    $transaction: vi.fn(async (work: (client: typeof transaction) => Promise<unknown>) =>
      work(transaction),
    ),
  };
  return { repository: new DeletedAccountsRepository(prismaDouble(prisma)), transaction };
};

describe('user.deleted rounds in the deletion record', () => {
  it('accepts the round field and keeps the first event without one valid', () => {
    expect(userDeletedEventSchema.safeParse(EVENT).success).toBe(true);
    expect(userDeletedEventSchema.safeParse({ ...EVENT, round: 2 }).success).toBe(true);
    expect(userDeletedEventSchema.safeParse({ ...EVENT, round: -1 }).success).toBe(false);
    expect(userDeletedEventSchema.safeParse({ ...EVENT, round: 1.5 }).success).toBe(false);
  });

  it('records the first event and does not look for a completed deletion', async () => {
    const { repository, transaction } = build(1);
    await expect(repository.record(EVENT)).resolves.toBe(true);
    expect(transaction.deletedAccount.updateMany).not.toHaveBeenCalled();
  });

  it('takes the same event twice without error and changes nothing when the first is round 0', async () => {
    const { repository, transaction } = build(0);
    await expect(repository.record(EVENT)).resolves.toBe(false);
    await expect(repository.record(EVENT)).resolves.toBe(false);
    expect(transaction.deletedAccount.updateMany).not.toHaveBeenCalled();
  });

  it('opens a completed deletion again on round 1, scoped to that account only', async () => {
    const { repository, transaction } = build(0, 1);
    await expect(repository.record({ ...EVENT, round: 1 })).resolves.toBe(true);
    const call = transaction.deletedAccount.updateMany.mock.calls[0] as unknown as [
      { where: Record<string, unknown>; data: Record<string, unknown> },
    ];
    expect(call[0].where).toEqual({
      accountHash: accountHash('user-gone'),
      purgedAt: { not: null },
    });
    expect(call[0].data).toMatchObject({ userId: 'user-gone', purgedAt: null, attempts: 0 });
  });

  it('is a no-op on round 2 while the deletion is still open (nothing completed to reopen)', async () => {
    const { repository } = build(0, 0);
    await expect(repository.record({ ...EVENT, round: 2 })).resolves.toBe(false);
  });

  it('refuses an empty user id without touching the database', async () => {
    const { repository, transaction } = build(1);
    await expect(repository.record({ ...EVENT, userId: '', round: 1 })).resolves.toBe(false);
    expect(transaction.deletedAccount.createMany).not.toHaveBeenCalled();
  });

  it('lets a database failure propagate so the service keeps the event on disk', async () => {
    const { repository, transaction } = build(0);
    transaction.deletedAccount.updateMany.mockRejectedValueOnce(new Error('db down'));
    await expect(repository.record({ ...EVENT, round: 1 })).rejects.toThrow('db down');
  });
});
