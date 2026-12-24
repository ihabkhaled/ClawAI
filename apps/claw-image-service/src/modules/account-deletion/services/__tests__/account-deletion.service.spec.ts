import { Logger } from '@nestjs/common';

import { AccountDeletionService } from '../account-deletion.service';

const EVENT = {
  eventId: 'event-1',
  userId: 'user-secret-id',
  deletedAt: '2026-12-12T10:00:00.000Z',
};
const done = { removed: 0, exhausted: false };
const counts = {
  images: { removed: 2, exhausted: false },
  videos: { removed: 1, exhausted: false },
  audios: done,
  videoProjects: { removed: 3, exhausted: false },
};

describe('Image AccountDeletionService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('deletes the data of the deleted user only', async () => {
    const repository = { deleteAllForUser: vi.fn().mockResolvedValue(counts) };

    await new AccountDeletionService(repository as never).handle(EVENT);

    expect(repository.deleteAllForUser).toHaveBeenCalledTimes(1);
    expect(repository.deleteAllForUser).toHaveBeenCalledWith('user-secret-id');
  });

  it('logs the event id, round and counts but never the account id', async () => {
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((message: unknown) => {
      lines.push(String(message));
    });
    const repository = { deleteAllForUser: vi.fn().mockResolvedValue(counts) };

    await new AccountDeletionService(repository as never).handle({ ...EVENT, round: 1 });

    const text = lines.join('\n');
    expect(text).toContain('event=event-1');
    expect(text).toContain('round=1');
    expect(text).toContain('images=2');
    expect(text).not.toContain('user-secret-id');
  });

  it('accepts the re-published rounds and a second run that finds nothing', async () => {
    const repository = {
      deleteAllForUser: vi
        .fn()
        .mockResolvedValue({ images: done, videos: done, audios: done, videoProjects: done }),
    };
    const service = new AccountDeletionService(repository as never);

    await service.handle(EVENT);
    await expect(service.handle({ ...EVENT, round: 2 })).resolves.toBeUndefined();
  });

  it.each([
    ['a missing user id', { eventId: 'e', deletedAt: EVENT.deletedAt }],
    ['an empty user id', { ...EVENT, userId: '' }],
    ['a bad timestamp', { ...EVENT, deletedAt: 'yesterday' }],
    ['a non-object payload', 'user.deleted'],
  ])('rejects %s without touching data', async (_label, payload) => {
    const repository = { deleteAllForUser: vi.fn() };

    await expect(new AccountDeletionService(repository as never).handle(payload)).rejects.toThrow(
      'Invalid user deletion event',
    );
    expect(repository.deleteAllForUser).not.toHaveBeenCalled();
  });

  it('propagates a repository failure so the broker retries', async () => {
    const repository = { deleteAllForUser: vi.fn().mockRejectedValue(new Error('db down')) };

    await expect(new AccountDeletionService(repository as never).handle(EVENT)).rejects.toThrow(
      'db down',
    );
  });

  it('fails the event when the batch cap was reached, so the retry resumes', async () => {
    const repository = {
      deleteAllForUser: vi.fn().mockResolvedValue({
        images: { removed: 200000, exhausted: true },
        videos: done,
        audios: done,
        videoProjects: done,
      }),
    };

    await expect(new AccountDeletionService(repository as never).handle(EVENT)).rejects.toThrow(
      'batch cap reached',
    );
  });

  it('fails the event when the video project purge hit the batch cap', async () => {
    const repository = {
      deleteAllForUser: vi.fn().mockResolvedValue({
        images: done,
        videos: done,
        audios: done,
        videoProjects: { removed: 200000, exhausted: true },
      }),
    };

    await expect(new AccountDeletionService(repository as never).handle(EVENT)).rejects.toThrow(
      'batch cap reached',
    );
  });
});
