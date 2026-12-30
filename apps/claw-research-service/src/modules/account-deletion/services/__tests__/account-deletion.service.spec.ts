import { Logger } from '@nestjs/common';

import { AccountDeletionService } from '../account-deletion.service';

const EVENT = {
  eventId: 'event-1',
  userId: 'user-secret-id',
  deletedAt: '2026-12-12T10:00:00.000Z',
};

const COUNTS = {
  claimEvidence: 6,
  claims: 3,
  sources: 12,
  runs: 2,
  jobSources: 4,
  jobCharges: 2,
  jobs: 1,
  crawlPages: 8,
  crawlRuns: 1,
  searchRuns: 5,
  fetchJobs: 7,
  costEntriesAnonymised: 3,
  mediaTranscriptionsAnonymised: 1,
  settingStamps: 0,
};

const ZERO_COUNTS = Object.fromEntries(Object.keys(COUNTS).map((key) => [key, 0]));

describe('Research AccountDeletionService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('purges only the user named in the event', async () => {
    const repository = { deleteAllForUser: vi.fn().mockResolvedValue(COUNTS) };

    await new AccountDeletionService(repository as never).handle({ ...EVENT, round: 1 });

    expect(repository.deleteAllForUser).toHaveBeenCalledTimes(1);
    expect(repository.deleteAllForUser).toHaveBeenCalledWith('user-secret-id');
  });

  it('logs the event id, round and counts but never the account id', async () => {
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((message: unknown) => {
      lines.push(String(message));
    });
    const repository = { deleteAllForUser: vi.fn().mockResolvedValue(COUNTS) };

    await new AccountDeletionService(repository as never).handle({ ...EVENT, round: 2 });

    const text = lines.join('\n');
    expect(text).toContain('event=event-1');
    expect(text).toContain('round=2');
    expect(text).toContain('runs=2');
    expect(text).not.toContain('user-secret-id');
  });

  it('is a no-op the second time: a redelivered event finds nothing and still succeeds', async () => {
    const repository = {
      deleteAllForUser: vi.fn().mockResolvedValueOnce(COUNTS).mockResolvedValueOnce(ZERO_COUNTS),
    };
    const service = new AccountDeletionService(repository as never);

    await service.handle(EVENT);
    await expect(service.handle(EVENT)).resolves.toBeUndefined();
    expect(repository.deleteAllForUser).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a missing user id', { eventId: 'e', deletedAt: EVENT.deletedAt }],
    ['an empty user id', { ...EVENT, userId: '' }],
    ['a bad timestamp', { ...EVENT, deletedAt: 'yesterday' }],
    ['a bad round', { ...EVENT, round: -1 }],
    ['a non-object payload', 'user.deleted'],
    ['a missing payload', undefined],
  ])('rejects %s without touching data', async (_label, payload) => {
    const repository = { deleteAllForUser: vi.fn() };

    await expect(new AccountDeletionService(repository as never).handle(payload)).rejects.toThrow(
      'Invalid user deletion event',
    );
    expect(repository.deleteAllForUser).not.toHaveBeenCalled();
  });

  it('lets a repository failure propagate so the broker retries', async () => {
    const repository = { deleteAllForUser: vi.fn().mockRejectedValue(new Error('db down')) };

    await expect(new AccountDeletionService(repository as never).handle(EVENT)).rejects.toThrow(
      'db down',
    );
  });

  it('finishes on the retry after a partial failure', async () => {
    const repository = {
      deleteAllForUser: vi
        .fn()
        .mockRejectedValueOnce(new Error('db down'))
        .mockResolvedValueOnce(COUNTS),
    };
    const service = new AccountDeletionService(repository as never);

    await expect(service.handle(EVENT)).rejects.toThrow('db down');
    await expect(service.handle(EVENT)).resolves.toBeUndefined();
    expect(repository.deleteAllForUser).toHaveBeenNthCalledWith(2, 'user-secret-id');
  });
});
