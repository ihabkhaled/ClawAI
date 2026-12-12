import { describe, expect, it, vi } from 'vitest';
import { AccountDeletionService } from '../account-deletion.service';

const EVENT = { eventId: 'event-1', userId: 'user-1', deletedAt: '2026-10-05T12:00:00.000Z' };
const DONE = { firstTime: true, complete: true };

describe('Threads AccountDeletionService', () => {
  it('validates the event and applies deletion using its stable ID', async () => {
    const repository = { applyDeletion: vi.fn().mockResolvedValue(DONE) };
    const service = new AccountDeletionService(repository as never);

    await service.handle(EVENT);

    expect(repository.applyDeletion).toHaveBeenCalledWith(
      'user-1',
      'event-1',
      new Date(EVENT.deletedAt),
    );
  });

  it('rejects malformed events without touching account data', async () => {
    const repository = { applyDeletion: vi.fn() };
    const service = new AccountDeletionService(repository as never);

    await expect(service.handle({ eventId: '', userId: 'user-1' })).rejects.toThrow(
      'Invalid user deletion event',
    );
    expect(repository.applyDeletion).not.toHaveBeenCalled();
  });

  it('accepts the repeated event of round 1 and 2 with the same event id', async () => {
    const repository = {
      applyDeletion: vi
        .fn()
        .mockResolvedValueOnce(DONE)
        .mockResolvedValue({ firstTime: false, complete: true }),
    };
    const service = new AccountDeletionService(repository as never);
    await service.handle(EVENT);
    await expect(service.handle({ ...EVENT, round: 1 })).resolves.toBeUndefined();
    await expect(service.handle({ ...EVENT, round: 2 })).resolves.toBeUndefined();
    expect(repository.applyDeletion).toHaveBeenCalledTimes(3);
  });

  it('fails the event when a step was not finished within its cap', async () => {
    const repository = {
      applyDeletion: vi.fn().mockResolvedValue({ firstTime: true, complete: false }),
    };
    await expect(new AccountDeletionService(repository as never).handle(EVENT)).rejects.toThrow(
      'Account data not fully deleted',
    );
  });

  it('fails the event when the repository fails', async () => {
    const repository = { applyDeletion: vi.fn().mockRejectedValue(new Error('db down')) };
    await expect(new AccountDeletionService(repository as never).handle(EVENT)).rejects.toThrow(
      'db down',
    );
  });
});
