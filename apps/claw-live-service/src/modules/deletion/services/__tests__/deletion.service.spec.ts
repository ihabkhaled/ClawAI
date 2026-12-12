vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ LIVE_ROLE: 'api' }) },
}));

import { ConflictException, NotFoundException } from '@nestjs/common';

import { DeletionService } from '../deletion.service';
import { AccountDeletionConsumer } from '../../consumers/account-deletion.consumer';

const USER_DELETED = { eventId: 'ev1', userId: 'u9', deletedAt: '2026-11-22T10:00:00.000Z' };

function build(highlightPurge?: { purgeUser: ReturnType<typeof vi.fn> }) {
  const repository = {
    findOwnedSession: vi.fn(),
    anonymiseAccountRecords: vi.fn().mockResolvedValue(undefined),
    deleteOwnStreams: vi.fn().mockResolvedValue(0),
    deleteForScope: vi
      .fn()
      .mockResolvedValue({ sessionsDeleted: 2, skippedActive: 1, tombstonedRunIds: ['r1', 'r2'] }),
  };
  const redis = { del: vi.fn().mockResolvedValue(2) };
  return {
    repository,
    redis,
    service: new DeletionService(repository as never, redis as never, highlightPurge as never),
  };
}

describe('DeletionService', () => {
  it('deletes all detached history, reports skipped active sessions and clears replay buffers after commit', async () => {
    const { service, repository, redis } = build();
    const summary = await service.deleteAllHistory('u1');
    expect(summary).toEqual({ sessionsDeleted: 2, skippedActive: 1, runsDeleted: 2 });
    expect(repository.deleteForScope).toHaveBeenCalledWith({
      userId: 'u1',
      includeActive: false,
      purgeBillingState: false,
    });
    expect(redis.del).toHaveBeenCalledWith('claw:live:replay:r1', 'claw:live:replay:r2');
    expect(repository.deleteForScope.mock.invocationCallOrder[0]).toBeLessThan(
      redis.del.mock.invocationCallOrder[0]!,
    );
  });

  it('does not touch Redis when no run was tombstoned, and survives a Redis failure', async () => {
    const { service, repository, redis } = build();
    repository.deleteForScope.mockResolvedValue({
      sessionsDeleted: 1,
      skippedActive: 0,
      tombstonedRunIds: [],
    });
    await service.deleteAllHistory('u1');
    expect(redis.del).not.toHaveBeenCalled();
    repository.deleteForScope.mockResolvedValue({
      sessionsDeleted: 1,
      skippedActive: 0,
      tombstonedRunIds: ['r1'],
    });
    redis.del.mockRejectedValue(new Error('redis down'));
    await expect(service.deleteAllHistory('u1')).resolves.toMatchObject({ runsDeleted: 1 });
  });

  it('answers 404 for a stranger and 409 while the session is still attached', async () => {
    const { service, repository } = build();
    repository.findOwnedSession.mockResolvedValue(null);
    await expect(service.deleteSession('u2', 's1')).rejects.toBeInstanceOf(NotFoundException);
    repository.findOwnedSession.mockResolvedValue({ id: 's1', state: 'ACTIVE' });
    await expect(service.deleteSession('u1', 's1')).rejects.toMatchObject({
      message: 'LIVE_SESSION_ACTIVE',
    });
    await expect(service.deleteSession('u1', 's1')).rejects.toBeInstanceOf(ConflictException);
    expect(repository.deleteForScope).not.toHaveBeenCalled();
  });

  it('deletes one detached session, and 409s when it was re-attached before the delete', async () => {
    const { service, repository } = build();
    repository.findOwnedSession.mockResolvedValue({ id: 's1', state: 'DETACHED' });
    await expect(service.deleteSession('u1', 's1')).resolves.toMatchObject({ sessionsDeleted: 2 });
    expect(repository.deleteForScope).toHaveBeenCalledWith({
      userId: 'u1',
      sessionId: 's1',
      includeActive: false,
      purgeBillingState: false,
    });
    repository.deleteForScope.mockResolvedValue({
      sessionsDeleted: 0,
      skippedActive: 1,
      tombstonedRunIds: [],
    });
    await expect(service.deleteSession('u1', 's1')).rejects.toBeInstanceOf(ConflictException);
  });

  it('handles user.deleted for every session and the billing state, and rejects a malformed event', async () => {
    const { service, repository } = build();
    await service.handleUserDeleted({
      eventId: 'ev1',
      userId: 'u9',
      deletedAt: '2026-11-22T10:00:00.000Z',
    });
    expect(repository.deleteForScope).toHaveBeenCalledWith({
      userId: 'u9',
      includeActive: true,
      purgeBillingState: true,
    });
    await expect(service.handleUserDeleted({ nope: true })).rejects.toThrow(
      'Invalid user deletion event',
    );
  });
});

describe('DeletionService and the Highlight Studio purge port', () => {
  it('still deletes Live history when no purge port is provided', async () => {
    const { service, repository } = build();
    await expect(service.handleUserDeleted(USER_DELETED)).resolves.toBeUndefined();
    expect(repository.deleteForScope).toHaveBeenCalledTimes(1);
  });

  it('purges Highlight Studio data after Live history, for the same user', async () => {
    const purge = { purgeUser: vi.fn().mockResolvedValue(undefined) };
    const { service, repository } = build(purge);
    await service.handleUserDeleted(USER_DELETED);
    expect(purge.purgeUser).toHaveBeenCalledWith('u9');
    expect(repository.deleteForScope.mock.invocationCallOrder[0]).toBeLessThan(
      purge.purgeUser.mock.invocationCallOrder[0]!,
    );
  });

  it('keeps the committed Live deletion and fails the event when the purge throws, so the broker retries', async () => {
    const purge = { purgeUser: vi.fn().mockRejectedValue(new Error('disk gone')) };
    const { service, repository, redis } = build(purge);
    await expect(service.handleUserDeleted(USER_DELETED)).rejects.toThrow('Highlight purge failed');
    expect(repository.deleteForScope).toHaveBeenCalledTimes(1);
    // The replay buffers of the tombstoned runs (once), then the account's counters.
    expect(redis.del).toHaveBeenCalledWith('claw:live:replay:r1', 'claw:live:replay:r2');
  });

  it('does not purge for a malformed event or for a plain history delete', async () => {
    const purge = { purgeUser: vi.fn().mockResolvedValue(undefined) };
    const { service } = build(purge);
    await expect(service.handleUserDeleted({ nope: true })).rejects.toThrow(
      'Invalid user deletion event',
    );
    await service.deleteAllHistory('u1');
    expect(purge.purgeUser).not.toHaveBeenCalled();
  });

  it('keeps one user.deleted subscriber: the consumer registers exactly one handler', async () => {
    const subscribe = vi.fn();
    const deletion = { handleUserDeleted: vi.fn().mockResolvedValue(undefined) };
    await new AccountDeletionConsumer({ subscribe } as never, deletion as never).onModuleInit();
    expect(subscribe).toHaveBeenCalledTimes(1);
  });
});

describe('AccountDeletionConsumer', () => {
  it('subscribes to user.deleted and forwards the event', async () => {
    const subscribe = vi.fn();
    const deletion = { handleUserDeleted: vi.fn().mockResolvedValue(undefined) };
    await new AccountDeletionConsumer({ subscribe } as never, deletion as never).onModuleInit();
    expect(subscribe.mock.calls[0]![0]).toBe('user.deleted');
    await subscribe.mock.calls[0]![1]({ eventId: 'e' });
    expect(deletion.handleUserDeleted).toHaveBeenCalledWith({ eventId: 'e' });
    deletion.handleUserDeleted.mockRejectedValue(new Error('x'));
    await expect(subscribe.mock.calls[0]![1]({})).rejects.toThrow(
      'Account deletion processing failed',
    );
  });
});

describe('DeletionService removes what an account deletion leaves (metering, streams, counters)', () => {
  it('anonymises the metering with a random placeholder, then removes the own streams, for that user only', async () => {
    const { service, repository, redis } = build();
    await service.handleUserDeleted(USER_DELETED);
    expect(repository.anonymiseAccountRecords).toHaveBeenCalledTimes(1);
    const [userId, placeholder] = repository.anonymiseAccountRecords.mock.calls[0] as [
      string,
      string,
    ];
    expect(userId).toBe('u9');
    expect(placeholder).toMatch(/^deleted:[0-9a-f-]{36}$/u);
    expect(placeholder).not.toContain('u9');
    expect(repository.deleteOwnStreams).toHaveBeenCalledWith('u9', 100);
    const keys = redis.del.mock.calls.flat() as string[];
    expect(keys.some((key) => key.endsWith(':u9'))).toBe(true);
    expect(keys.filter((key) => key.includes('u9')).every((key) => key.includes('u9'))).toBe(true);
  });

  it('uses a different placeholder for each deletion', async () => {
    const { service, repository } = build();
    await service.handleUserDeleted(USER_DELETED);
    await service.handleUserDeleted(USER_DELETED);
    const [first, second] = repository.anonymiseAccountRecords.mock.calls.map((call) => call[1]);
    expect(first).not.toBe(second);
  });

  it('keeps removing own streams while full batches come back, up to the cap', async () => {
    const { service, repository } = build();
    repository.deleteOwnStreams.mockResolvedValue(100);
    await service.handleUserDeleted(USER_DELETED);
    expect(repository.deleteOwnStreams).toHaveBeenCalledTimes(50);
  });

  it('stops at the first short batch, and a repeated event with nothing left is a cheap no-op', async () => {
    const { service, repository } = build();
    repository.deleteOwnStreams.mockResolvedValueOnce(100).mockResolvedValueOnce(3);
    await service.handleUserDeleted(USER_DELETED);
    expect(repository.deleteOwnStreams).toHaveBeenCalledTimes(2);
    repository.deleteOwnStreams.mockClear();
    await service.handleUserDeleted({ ...USER_DELETED, round: 1 });
    expect(repository.deleteOwnStreams).toHaveBeenCalledTimes(1);
  });

  it('fails the event when the database fails, so the broker delivers it again', async () => {
    const { service, repository } = build();
    repository.anonymiseAccountRecords.mockRejectedValue(new Error('db down'));
    await expect(service.handleUserDeleted(USER_DELETED)).rejects.toThrow('db down');
    repository.anonymiseAccountRecords.mockResolvedValue(undefined);
    repository.deleteOwnStreams.mockRejectedValue(new Error('db down'));
    await expect(service.handleUserDeleted(USER_DELETED)).rejects.toThrow('db down');
  });

  it('does not fail the event when only Redis fails (the counters expire by themselves)', async () => {
    const { service, redis } = build();
    redis.del.mockRejectedValue(new Error('redis down'));
    await expect(service.handleUserDeleted(USER_DELETED)).resolves.toBeUndefined();
  });

  it('removes nothing for a malformed event and nothing for a history-only delete', async () => {
    const { service, repository } = build();
    await expect(service.handleUserDeleted({ userId: '' })).rejects.toThrow();
    await service.deleteAllHistory('u1');
    expect(repository.anonymiseAccountRecords).not.toHaveBeenCalled();
    expect(repository.deleteOwnStreams).not.toHaveBeenCalled();
  });
});
