import { ACCOUNT_DELETION_BATCH_SIZE } from '../../constants/account-deletion.constants';
import { AccountDeletionService } from '../account-deletion.service';

const event = { eventId: 'event-1', userId: 'user-1', deletedAt: '2026-12-12T00:00:00.000Z' };

function build(batches: number[] = []) {
  const queue = [...batches];
  const repository = { stripUserIdBatch: vi.fn(async () => queue.shift() ?? 0) };
  return { repository, service: new AccountDeletionService(repository as never) };
}

describe('Server logs AccountDeletionService', () => {
  it('rejects an invalid event and touches nothing', async () => {
    const { service, repository } = build();

    await expect(service.handle({ eventId: 'e', deletedAt: event.deletedAt })).rejects.toThrow(
      'Invalid user deletion event',
    );
    await expect(service.handle({ ...event, userId: '' })).rejects.toThrow(
      'Invalid user deletion event',
    );
    await expect(service.handle(null)).rejects.toThrow('Invalid user deletion event');
    expect(repository.stripUserIdBatch).not.toHaveBeenCalled();
  });

  it('strips the event user in batches until a short batch', async () => {
    const { service, repository } = build([ACCOUNT_DELETION_BATCH_SIZE, 9]);

    await expect(service.handle({ ...event, round: 2 })).resolves.toBe(
      ACCOUNT_DELETION_BATCH_SIZE + 9,
    );
    expect(repository.stripUserIdBatch).toHaveBeenCalledTimes(2);
    expect(repository.stripUserIdBatch).toHaveBeenCalledWith('user-1', ACCOUNT_DELETION_BATCH_SIZE);
  });

  it('is a no-op that succeeds when nothing is left (second run)', async () => {
    const { service } = build();

    await expect(service.handle(event)).resolves.toBe(0);
  });

  it('propagates a repository failure so the broker retries, then completes', async () => {
    const { service, repository } = build();
    repository.stripUserIdBatch.mockRejectedValueOnce(new Error('mongo down'));

    await expect(service.handle(event)).rejects.toThrow('mongo down');
    await expect(service.handle(event)).resolves.toBe(0);
  });

  it('fails when the batch limit is reached, so the broker retries', async () => {
    const { service, repository } = build();
    repository.stripUserIdBatch.mockResolvedValue(ACCOUNT_DELETION_BATCH_SIZE);

    await expect(service.handle(event)).rejects.toThrow('Account deletion batch limit reached');
  });
});
