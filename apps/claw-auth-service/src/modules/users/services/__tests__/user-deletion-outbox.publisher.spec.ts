import { describe, expect, it, vi } from 'vitest';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import { UserDeletionOutboxPublisher } from '../user-deletion-outbox.publisher';

const redisPurge = { purge: vi.fn().mockResolvedValue(0) };

describe('UserDeletionOutboxPublisher', () => {
  it('publishes the deletion event and marks the outbox row published', async () => {
    const event = {
      id: 'row-1',
      eventId: 'event-1',
      userId: 'user-private-1',
      deletedAt: new Date('2026-10-05T12:00:00.000Z'),
      attempts: 1,
      round: 2,
    };
    const repository = {
      recoverStalled: vi.fn(),
      claimBatch: vi.fn().mockResolvedValue([event]),
      markPublished: vi.fn(),
      scheduleNextRound: vi.fn(),
      markFailed: vi.fn(),
    };
    const rabbit = { publishConfirmed: vi.fn().mockResolvedValue(undefined) };
    const publisher = new UserDeletionOutboxPublisher(
      repository as never,
      rabbit as never,
      redisPurge as never,
    );

    await publisher.drain();

    expect(rabbit.publishConfirmed).toHaveBeenCalledWith(EventPattern.USER_DELETED, {
      eventId: 'event-1',
      userId: 'user-private-1',
      deletedAt: event.deletedAt.toISOString(),
      timestamp: event.deletedAt.toISOString(),
      round: 2,
    });
    // The last delivery forgets the user id.
    expect(repository.markPublished).toHaveBeenCalledWith('row-1');
    expect(repository.scheduleNextRound).not.toHaveBeenCalled();
    expect(repository.markFailed).not.toHaveBeenCalled();
  });

  it('stores a sanitized retry on broker failure', async () => {
    const event = {
      id: 'row-1',
      eventId: 'event-1',
      userId: 'user-private-1',
      deletedAt: new Date('2026-10-05T12:00:00.000Z'),
      attempts: 2,
    };
    const repository = {
      recoverStalled: vi.fn(),
      claimBatch: vi.fn().mockResolvedValue([event]),
      markPublished: vi.fn(),
      markFailed: vi.fn(),
    };
    const rabbit = {
      publishConfirmed: vi.fn().mockRejectedValue(new Error('secret broker detail')),
    };
    const publisher = new UserDeletionOutboxPublisher(
      repository as never,
      rabbit as never,
      redisPurge as never,
    );

    await publisher.drain();

    expect(repository.markFailed).toHaveBeenCalledWith('row-1', 2, expect.any(Date));
    expect(repository.markPublished).not.toHaveBeenCalled();
  });

  // `publish` returns quietly with no channel; the row would then forget the user id for good.
  it('keeps the user id when the broker has no channel to confirm on', async () => {
    const repository = {
      recoverStalled: vi.fn(),
      claimBatch: vi.fn().mockResolvedValue([
        {
          id: 'row-1',
          eventId: 'event-1',
          userId: 'user-private-1',
          deletedAt: new Date('2026-10-05T12:00:00.000Z'),
          attempts: 1,
        },
      ]),
      markPublished: vi.fn(),
      markFailed: vi.fn(),
    };
    const rabbit = new RabbitMQService({ url: 'amqp://unused', serviceName: 'auth-service' });
    const publisher = new UserDeletionOutboxPublisher(
      repository as never,
      rabbit,
      redisPurge as never,
    );

    await expect(publisher.drain()).resolves.toBe(0);

    expect(repository.markPublished).not.toHaveBeenCalled();
    expect(repository.markFailed).toHaveBeenCalledWith('row-1', 1, expect.any(Date));
  });

  // ADR-293: the same event goes out at once, after an hour and after a day.
  it('re-arms the row for the next delivery and keeps the user id until the last one', async () => {
    const event = {
      id: 'row-1',
      eventId: 'event-1',
      userId: 'user-private-1',
      deletedAt: new Date('2026-10-05T12:00:00.000Z'),
      attempts: 1,
      round: 0,
    };
    const repository = {
      recoverStalled: vi.fn(),
      claimBatch: vi.fn().mockResolvedValue([event]),
      markPublished: vi.fn(),
      scheduleNextRound: vi.fn(),
      markFailed: vi.fn(),
    };
    const rabbit = { publishConfirmed: vi.fn().mockResolvedValue(undefined) };
    const publisher = new UserDeletionOutboxPublisher(
      repository as never,
      rabbit as never,
      redisPurge as never,
    );

    await publisher.drain();

    expect(rabbit.publishConfirmed).toHaveBeenCalledWith(
      EventPattern.USER_DELETED,
      expect.objectContaining({ eventId: 'event-1', round: 0 }),
    );
    expect(repository.scheduleNextRound).toHaveBeenCalledWith(event);
    expect(repository.markPublished).not.toHaveBeenCalled();
  });

  it('clears the account counters before every delivery and still publishes when Redis fails', async () => {
    const purge = vi.fn().mockResolvedValue(-1);
    const repository = {
      recoverStalled: vi.fn(),
      claimBatch: vi.fn().mockResolvedValue([
        {
          id: 'row-1',
          eventId: 'event-1',
          userId: 'user-private-1',
          deletedAt: new Date('2026-10-05T12:00:00.000Z'),
          attempts: 1,
          round: 1,
        },
      ]),
      markPublished: vi.fn(),
      scheduleNextRound: vi.fn(),
      markFailed: vi.fn(),
    };
    const rabbit = { publishConfirmed: vi.fn().mockResolvedValue(undefined) };
    const publisher = new UserDeletionOutboxPublisher(
      repository as never,
      rabbit as never,
      { purge } as never,
    );

    await publisher.drain();

    expect(purge).toHaveBeenCalledWith('user-private-1');
    expect(rabbit.publishConfirmed).toHaveBeenCalledTimes(1);
  });

  it('never publishes a row that has already forgotten its user id', async () => {
    const repository = {
      recoverStalled: vi.fn(),
      claimBatch: vi.fn().mockResolvedValue([
        {
          id: 'row-1',
          eventId: 'event-1',
          userId: null,
          deletedAt: new Date(),
          attempts: 1,
          round: 2,
        },
      ]),
      markPublished: vi.fn(),
      scheduleNextRound: vi.fn(),
      markFailed: vi.fn(),
    };
    const rabbit = { publishConfirmed: vi.fn() };
    const publisher = new UserDeletionOutboxPublisher(
      repository as never,
      rabbit as never,
      redisPurge as never,
    );

    await expect(publisher.drain()).resolves.toBe(0);
    expect(rabbit.publishConfirmed).not.toHaveBeenCalled();
  });
});
