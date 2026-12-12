import { AccountDeletionService } from '../account-deletion.service';

const event = { eventId: 'event-1', userId: 'user-1', deletedAt: '2026-12-12T00:00:00.000Z' };

function build(
  batches: Array<Array<{ id: string; provider: string; encryptedTokens: string | null }>>,
) {
  const queue = [...batches];
  const repository = {
    findConnectorBatch: vi.fn(async () => queue.shift() ?? []),
    purgeConnectors: vi.fn().mockResolvedValue({ removed: 7, complete: true }),
    purgeUserRows: vi.fn().mockResolvedValue({ removed: 3, complete: true }),
    detachUserReferences: vi.fn().mockResolvedValue(1),
  };
  const revoker = { revoke: vi.fn().mockResolvedValue(true) };
  return {
    repository,
    revoker,
    service: new AccountDeletionService(repository as never, revoker as never),
  };
}

describe('Workspace AccountDeletionService', () => {
  it('rejects an event without a valid user id and touches nothing', async () => {
    const { service, repository } = build([]);

    await expect(service.handle({ eventId: 'e', deletedAt: event.deletedAt })).rejects.toThrow(
      'Invalid user deletion event',
    );
    await expect(service.handle({ ...event, userId: '' })).rejects.toThrow(
      'Invalid user deletion event',
    );
    await expect(service.handle(null)).rejects.toThrow('Invalid user deletion event');
    expect(repository.findConnectorBatch).not.toHaveBeenCalled();
    expect(repository.purgeUserRows).not.toHaveBeenCalled();
  });

  it('revokes each connector at its provider before purging it, scoped to the event user', async () => {
    const connectors = [
      { id: 'c1', provider: 'GMAIL', encryptedTokens: 'enc1' },
      { id: 'c2', provider: 'SLACK', encryptedTokens: 'enc2' },
    ];
    const { service, repository, revoker } = build([connectors]);
    const order: string[] = [];
    revoker.revoke.mockImplementation(async () => {
      order.push('revoke');
      return true;
    });
    repository.purgeConnectors.mockImplementation(async () => {
      order.push('purge');
      return { removed: 7, complete: true };
    });

    const counts = await service.handle({ ...event, round: 1 });

    expect(repository.findConnectorBatch).toHaveBeenCalledWith('user-1', expect.any(Number));
    expect(revoker.revoke).toHaveBeenCalledTimes(2);
    expect(order).toEqual(['revoke', 'revoke', 'purge']);
    expect(repository.purgeConnectors).toHaveBeenCalledWith('user-1', ['c1', 'c2']);
    expect(repository.purgeUserRows).toHaveBeenCalledWith('user-1');
    expect(counts).toEqual({ connectors: 2, providerGrantsRevoked: 2, rows: 7 + 3 + 1 });
  });

  it('replaces the user id on kept rows with a placeholder that does not contain it', async () => {
    const { service, repository } = build([]);

    await service.handle(event);

    const [id, placeholder] = repository.detachUserReferences.mock.calls[0] as [string, string];
    expect(id).toBe('user-1');
    expect(placeholder).toMatch(/^deleted-user-[0-9a-f-]{36}$/);
    // The fixed prefix is itself "deleted-user-", so a random id starting with 1 would contain "user-1" by chance.
    expect(placeholder.replace(/^deleted-user-/, '')).not.toContain('user-1');
  });

  it('keeps purging when the provider revocation is not confirmed', async () => {
    const { service, repository, revoker } = build([
      [{ id: 'c1', provider: 'MICROSOFT_ONEDRIVE', encryptedTokens: 'enc' }],
    ]);
    revoker.revoke.mockResolvedValue(false);

    const counts = await service.handle(event);

    expect(repository.purgeConnectors).toHaveBeenCalledWith('user-1', ['c1']);
    expect(counts.providerGrantsRevoked).toBe(0);
  });

  it('is cheap and succeeds when nothing is left (second run)', async () => {
    const { service, repository, revoker } = build([]);
    repository.purgeUserRows.mockResolvedValue({ removed: 0, complete: true });
    repository.detachUserReferences.mockResolvedValue(0);

    await expect(service.handle(event)).resolves.toEqual({
      connectors: 0,
      providerGrantsRevoked: 0,
      rows: 0,
    });
    expect(revoker.revoke).not.toHaveBeenCalled();
    expect(repository.purgeConnectors).not.toHaveBeenCalled();
  });

  it('fails when a purge stopped at its batch limit, so the broker retries', async () => {
    const { service, repository } = build([]);
    repository.purgeUserRows.mockResolvedValue({ removed: 500, complete: false });

    await expect(service.handle(event)).rejects.toThrow('Account deletion batch limit reached');
    expect(repository.detachUserReferences).not.toHaveBeenCalled();
  });

  it('propagates a repository failure so the broker retries', async () => {
    const { service, repository } = build([
      [{ id: 'c1', provider: 'GMAIL', encryptedTokens: null }],
    ]);
    repository.purgeConnectors.mockRejectedValue(new Error('db down'));

    await expect(service.handle(event)).rejects.toThrow('db down');
    expect(repository.purgeUserRows).not.toHaveBeenCalled();
  });

  it('completes on the retry after a partial failure', async () => {
    const { service, repository, revoker } = build([
      [{ id: 'c1', provider: 'GMAIL', encryptedTokens: null }],
    ]);
    repository.purgeUserRows.mockRejectedValueOnce(new Error('timeout'));

    await expect(service.handle(event)).rejects.toThrow('timeout');
    // The connectors went in the first run, so the retry finds none left and only finishes the rest.
    await expect(service.handle(event)).resolves.toMatchObject({ connectors: 0 });
    expect(repository.purgeConnectors).toHaveBeenCalledTimes(1);
    expect(repository.purgeUserRows).toHaveBeenCalledTimes(2);
    expect(revoker.revoke).toHaveBeenCalledTimes(1);
  });
});
