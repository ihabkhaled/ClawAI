import { describe, expect, it, vi } from 'vitest';
import { AccountDeletionService } from '../account-deletion.service';

describe('Thread Generation AccountDeletionService', () => {
  it('validates the event and applies deletion using its stable ID', async () => {
    const repository = {
      applyDeletion: vi.fn().mockResolvedValue({ firstTime: true, complete: true }),
    };
    const service = new AccountDeletionService(repository as never);
    const deletedAt = '2026-10-05T12:00:00.000Z';

    await service.handle({ eventId: 'event-1', userId: 'user-1', deletedAt });

    expect(repository.applyDeletion).toHaveBeenCalledWith('user-1', 'event-1', new Date(deletedAt));
  });

  it('rejects malformed events without touching account data', async () => {
    const repository = { applyDeletion: vi.fn() };
    const service = new AccountDeletionService(repository as never);

    await expect(service.handle({ eventId: '', userId: 'user-1' })).rejects.toThrow(
      'Invalid user deletion event',
    );
    expect(repository.applyDeletion).not.toHaveBeenCalled();
  });

  it('accepts the repeated event of round 1 and 2 and applies it again', async () => {
    const repository = {
      applyDeletion: vi
        .fn()
        .mockResolvedValueOnce({ firstTime: true, complete: true })
        .mockResolvedValue({ firstTime: false, complete: true }),
    };
    const service = new AccountDeletionService(repository as never);
    const event = { eventId: 'event-1', userId: 'user-1', deletedAt: '2026-10-05T12:00:00.000Z' };

    await service.handle(event);
    await expect(service.handle({ ...event, round: 1 })).resolves.toBeUndefined();
    await expect(service.handle({ ...event, round: 2 })).resolves.toBeUndefined();
    expect(repository.applyDeletion).toHaveBeenCalledTimes(3);
  });

  it('fails the event when the repository fails, so the broker delivers it again', async () => {
    const repository = { applyDeletion: vi.fn().mockRejectedValue(new Error('db down')) };
    await expect(
      new AccountDeletionService(repository as never).handle({
        eventId: 'event-1',
        userId: 'user-1',
        deletedAt: '2026-10-05T12:00:00.000Z',
      }),
    ).rejects.toThrow('db down');
  });

  it('fails the event when jobs were left after the batch cap', async () => {
    const repository = {
      applyDeletion: vi.fn().mockResolvedValue({ firstTime: true, complete: false }),
    };
    await expect(
      new AccountDeletionService(repository as never).handle({
        eventId: 'event-1',
        userId: 'user-1',
        deletedAt: '2026-10-05T12:00:00.000Z',
      }),
    ).rejects.toThrow('Generation jobs not fully deleted');
  });
});
