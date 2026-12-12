import { ACCOUNT_DELETION_BATCH_SIZE } from '../../constants/account-deletion.constants';
import { AccountDeletionService } from '../account-deletion.service';

const event = { eventId: 'event-1', userId: 'user-1', deletedAt: '2026-12-12T00:00:00.000Z' };

function build(batches: number[]) {
  const queue = [...batches];
  const repository = {
    deleteDecisionBatch: vi.fn(async () => queue.shift() ?? 0),
    detachUserReferences: vi.fn().mockResolvedValue(2),
  };
  return { repository, service: new AccountDeletionService(repository as never) };
}

describe('Routing AccountDeletionService', () => {
  it('rejects an event without a valid user id and touches nothing', async () => {
    const { service, repository } = build([]);

    await expect(service.handle({ eventId: 'e', deletedAt: event.deletedAt })).rejects.toThrow(
      'Invalid user deletion event',
    );
    await expect(service.handle({ ...event, userId: '' })).rejects.toThrow(
      'Invalid user deletion event',
    );
    await expect(service.handle(undefined)).rejects.toThrow('Invalid user deletion event');
    expect(repository.deleteDecisionBatch).not.toHaveBeenCalled();
    expect(repository.detachUserReferences).not.toHaveBeenCalled();
  });

  it('deletes the event user decisions in batches until a short batch', async () => {
    const { service, repository } = build([ACCOUNT_DELETION_BATCH_SIZE, 5]);

    const counts = await service.handle({ ...event, round: 2 });

    expect(repository.deleteDecisionBatch).toHaveBeenCalledTimes(2);
    expect(repository.deleteDecisionBatch).toHaveBeenCalledWith(
      'user-1',
      ACCOUNT_DELETION_BATCH_SIZE,
    );
    expect(counts).toEqual({ decisions: ACCOUNT_DELETION_BATCH_SIZE + 5, configRowsDetached: 2 });
  });

  it('replaces the user id on kept configuration with a placeholder that does not contain it', async () => {
    const { service, repository } = build([]);

    await service.handle(event);

    const [id, placeholder] = repository.detachUserReferences.mock.calls[0] as [string, string];
    expect(id).toBe('user-1');
    expect(placeholder).toMatch(/^deleted-user-[0-9a-f-]{36}$/);
    // The fixed prefix is itself "deleted-user-", so a random id starting with 1 would contain "user-1" by chance.
    expect(placeholder.replace(/^deleted-user-/, '')).not.toContain('user-1');
  });

  it('is a no-op that succeeds when nothing is left (second run)', async () => {
    const { service, repository } = build([]);
    repository.detachUserReferences.mockResolvedValue(0);

    await expect(service.handle(event)).resolves.toEqual({ decisions: 0, configRowsDetached: 0 });
  });

  it('propagates a repository failure so the broker retries', async () => {
    const { service, repository } = build([]);
    repository.deleteDecisionBatch.mockRejectedValue(new Error('db down'));

    await expect(service.handle(event)).rejects.toThrow('db down');
    expect(repository.detachUserReferences).not.toHaveBeenCalled();
  });

  it('completes on the retry after a partial failure', async () => {
    const { service, repository } = build([ACCOUNT_DELETION_BATCH_SIZE]);
    repository.deleteDecisionBatch
      .mockResolvedValueOnce(ACCOUNT_DELETION_BATCH_SIZE)
      .mockRejectedValueOnce(new Error('timeout'));

    await expect(service.handle(event)).rejects.toThrow('timeout');
    repository.deleteDecisionBatch.mockResolvedValue(3);
    await expect(service.handle(event)).resolves.toMatchObject({ decisions: 3 });
  });

  it('fails when the batch limit is reached, so the broker retries', async () => {
    const { service, repository } = build([]);
    repository.deleteDecisionBatch.mockResolvedValue(ACCOUNT_DELETION_BATCH_SIZE);

    await expect(service.handle(event)).rejects.toThrow('Account deletion batch limit reached');
    expect(repository.detachUserReferences).not.toHaveBeenCalled();
  });
});
