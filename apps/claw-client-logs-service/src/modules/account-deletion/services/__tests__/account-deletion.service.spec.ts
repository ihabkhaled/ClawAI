import { ACCOUNT_DELETION_BATCH_SIZE } from '../../constants/account-deletion.constants';
import { AccountDeletionService } from '../account-deletion.service';

const event = { eventId: 'event-1', userId: 'user-1', deletedAt: '2026-12-12T00:00:00.000Z' };

function build(batches: Array<{ userLogs: number; sessionLogs: number }> = []) {
  const queue = [...batches];
  const repository = {
    deleteClientLogBatch: vi.fn(async () => queue.shift() ?? { userLogs: 0, sessionLogs: 0 }),
  };
  return { repository, service: new AccountDeletionService(repository as never) };
}

describe('Client logs AccountDeletionService', () => {
  it('rejects an invalid event and touches nothing', async () => {
    const { service, repository } = build();

    await expect(service.handle({ eventId: 'e', deletedAt: event.deletedAt })).rejects.toThrow(
      'Invalid user deletion event',
    );
    await expect(service.handle({ ...event, userId: '' })).rejects.toThrow(
      'Invalid user deletion event',
    );
    await expect(service.handle(undefined)).rejects.toThrow('Invalid user deletion event');
    expect(repository.deleteClientLogBatch).not.toHaveBeenCalled();
  });

  it('deletes the event user logs in batches until a short batch', async () => {
    const { service, repository } = build([
      { userLogs: ACCOUNT_DELETION_BATCH_SIZE, sessionLogs: 4 },
      { userLogs: 6, sessionLogs: 0 },
    ]);

    await expect(service.handle({ ...event, round: 1 })).resolves.toBe(
      ACCOUNT_DELETION_BATCH_SIZE + 4 + 6,
    );
    expect(repository.deleteClientLogBatch).toHaveBeenCalledTimes(2);
    expect(repository.deleteClientLogBatch).toHaveBeenCalledWith(
      'user-1',
      ACCOUNT_DELETION_BATCH_SIZE,
    );
  });

  it('is a no-op that succeeds when nothing is left (second run)', async () => {
    const { service } = build();

    await expect(service.handle(event)).resolves.toBe(0);
  });

  it('propagates a repository failure so the broker retries, then completes', async () => {
    const { service, repository } = build();
    repository.deleteClientLogBatch.mockRejectedValueOnce(new Error('mongo down'));

    await expect(service.handle(event)).rejects.toThrow('mongo down');
    await expect(service.handle(event)).resolves.toBe(0);
  });

  it('fails when the batch limit is reached, so the broker retries', async () => {
    const { service, repository } = build();
    repository.deleteClientLogBatch.mockResolvedValue({
      userLogs: ACCOUNT_DELETION_BATCH_SIZE,
      sessionLogs: 0,
    });

    await expect(service.handle(event)).rejects.toThrow('Account deletion batch limit reached');
  });
});
