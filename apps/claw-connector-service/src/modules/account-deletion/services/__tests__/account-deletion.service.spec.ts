import { AccountDeletionService } from '../account-deletion.service';

const event = { eventId: 'event-1', userId: 'user-1', deletedAt: '2026-12-12T00:00:00.000Z' };

function build(detached = 2) {
  const repository = { detachProviderDefinitionAuthor: vi.fn().mockResolvedValue(detached) };
  return { repository, service: new AccountDeletionService(repository as never) };
}

describe('Connector AccountDeletionService', () => {
  it('detaches only the event user from the provider definitions', async () => {
    const { service, repository } = build();

    await expect(service.handle({ ...event, round: 1 })).resolves.toBe(2);
    expect(repository.detachProviderDefinitionAuthor).toHaveBeenCalledWith('user-1');
  });

  it('rejects an invalid event and touches nothing', async () => {
    const { service, repository } = build();

    await expect(service.handle({ eventId: 'e', deletedAt: event.deletedAt })).rejects.toThrow(
      'Invalid user deletion event',
    );
    await expect(service.handle({ ...event, userId: '' })).rejects.toThrow(
      'Invalid user deletion event',
    );
    await expect(service.handle('nope')).rejects.toThrow('Invalid user deletion event');
    expect(repository.detachProviderDefinitionAuthor).not.toHaveBeenCalled();
  });

  it('is a no-op that succeeds when nothing is left (second run)', async () => {
    const { service } = build(0);

    await expect(service.handle(event)).resolves.toBe(0);
  });

  it('propagates a repository failure so the broker retries', async () => {
    const { service, repository } = build();
    repository.detachProviderDefinitionAuthor.mockRejectedValueOnce(new Error('db down'));

    await expect(service.handle(event)).rejects.toThrow('db down');
    await expect(service.handle(event)).resolves.toBe(2);
  });
});
