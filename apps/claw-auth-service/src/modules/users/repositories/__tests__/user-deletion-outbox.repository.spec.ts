import { describe, expect, it, vi } from 'vitest';
import { UserDeletionOutboxRepository } from '../user-deletion-outbox.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

describe('UserDeletionOutboxRepository', () => {
  it('deletes sessions and account with a same-transaction outbox record', async () => {
    const calls: string[] = [];
    const tx = {
      session: {
        findMany: vi.fn(async () => [{ id: 's-web' }, { id: 's-ext' }]),
        updateMany: vi.fn(async () => {
          calls.push('sessions');
          return { count: 2 };
        }),
      },
      user: {
        delete: vi.fn(async () => {
          calls.push('user');
          return { id: 'user-private-1' };
        }),
      },
      userDeletionOutboxEvent: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          calls.push('outbox');
          return data;
        }),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (operation: (client: unknown) => unknown) => operation(tx)),
    };
    const erasure = {
      erase: vi.fn(async (_client: unknown) => {
        calls.push('erase');
      }),
    };
    const client = prismaDouble(prisma);
    const repository = new UserDeletionOutboxRepository(client, erasure as never);
    const deletedAt = new Date('2026-10-05T12:00:00.000Z');

    // The ids are read before the cascade removes the rows, so they can be published.
    await expect(repository.deleteAccount('user-private-1', deletedAt)).resolves.toEqual([
      's-web',
      's-ext',
    ]);

    // The erasure runs in the same transaction, after the user row and before the event is written.
    expect(calls).toEqual(['sessions', 'user', 'erase', 'outbox']);
    expect(erasure.erase).toHaveBeenCalledWith(
      expect.anything(),
      'user-private-1',
      expect.stringMatching(/^deleted:[0-9a-f-]{36}$/),
      deletedAt,
    );
    // Erased through the transaction's own client, never the root one.
    expect(erasure.erase.mock.calls[0]?.[0]).not.toBe(client);
    const event = tx.userDeletionOutboxEvent.create.mock.calls[0]?.[0].data;
    expect(event?.userId).toBe('user-private-1');
    expect(event?.userIdDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(event?.deletedAt).toEqual(deletedAt);
    expect(event?.round).toBeUndefined();
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('requeues a failed delivery without recording its error text', async () => {
    const update = vi.fn().mockResolvedValue({});
    const repository = new UserDeletionOutboxRepository(
      prismaDouble({ userDeletionOutboxEvent: { update } }),
      {} as never,
    );

    await repository.markFailed('event-1', 3, new Date('2026-10-05T12:01:00.000Z'));

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'PENDING',
          attempts: 3,
          lastErrorCode: 'PUBLISH_FAILED',
        }),
      }),
    );
    expect(JSON.stringify(update.mock.calls)).not.toContain('secret');
  });

  it('re-arms the next delivery from the deletion time and keeps the user id', async () => {
    const update = vi.fn().mockResolvedValue({});
    const repository = new UserDeletionOutboxRepository(
      prismaDouble({ userDeletionOutboxEvent: { update } }),
      {} as never,
    );
    const deletedAt = new Date('2026-10-05T12:00:00.000Z');

    await repository.scheduleNextRound({ id: 'row-1', round: 0, deletedAt } as never);
    await repository.scheduleNextRound({ id: 'row-1', round: 1, deletedAt } as never);

    const first = update.mock.calls[0]?.[0];
    const second = update.mock.calls[1]?.[0];
    expect(first.data).toMatchObject({ status: 'PENDING', round: 1, attempts: 0 });
    expect(first.data.availableAt).toEqual(new Date('2026-10-05T13:00:00.000Z'));
    expect(second.data).toMatchObject({ round: 2 });
    expect(second.data.availableAt).toEqual(new Date('2026-10-06T12:00:00.000Z'));
    // Neither delivery that is still to come may clear the id.
    expect(JSON.stringify(update.mock.calls)).not.toContain('userId');
  });

  it('forgets the user id and its digest only on the last delivery', async () => {
    const update = vi.fn().mockResolvedValue({});
    const repository = new UserDeletionOutboxRepository(
      prismaDouble({ userDeletionOutboxEvent: { update } }),
      {} as never,
    );

    await repository.markPublished('row-1');

    expect(update.mock.calls[0]?.[0].data).toMatchObject({
      status: 'PUBLISHED',
      userId: null,
      userIdDigest: null,
    });
  });
});
