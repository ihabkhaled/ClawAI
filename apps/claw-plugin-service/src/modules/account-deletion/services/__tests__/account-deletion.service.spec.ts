import { Logger } from '@nestjs/common';

import { AccountDeletionService } from '../account-deletion.service';

const EVENT = {
  eventId: 'event-1',
  userId: 'user-secret-id',
  deletedAt: '2026-10-13T10:00:00.000Z',
};

const extras = () => ({
  deleteInvocationsInBatches: vi.fn().mockResolvedValue({ removed: 0, complete: true }),
  anonymiseAdminReferences: vi.fn().mockResolvedValue(undefined),
});

describe('Plugin AccountDeletionService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('deletes the plugin data of the deleted user', async () => {
    const repository = {
      ...extras(),
      deleteAllForUser: vi.fn().mockResolvedValue({
        installs: 2,
        credentials: 1,
        consents: 3,
        invocations: 9,
        servers: 4,
      }),
    };
    const service = new AccountDeletionService(repository as never);

    await service.handle(EVENT);

    expect(repository.deleteAllForUser).toHaveBeenCalledWith('user-secret-id');
  });

  it('logs the event id and counts but never the account id', async () => {
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((message: unknown) => {
      lines.push(String(message));
    });
    const repository = {
      ...extras(),
      deleteAllForUser: vi.fn().mockResolvedValue({
        installs: 2,
        credentials: 1,
        consents: 3,
        invocations: 9,
        servers: 4,
      }),
    };

    await new AccountDeletionService(repository as never).handle(EVENT);

    expect(lines.join('\n')).toContain('event=event-1');
    expect(lines.join('\n')).toContain('installs=2');
    expect(lines.join('\n')).toContain('servers=4');
    expect(lines.join('\n')).not.toContain('user-secret-id');
  });

  it('is safe to run twice: a redelivered event finds nothing and still succeeds', async () => {
    const repository = {
      ...extras(),
      deleteAllForUser: vi.fn().mockResolvedValue({
        installs: 0,
        credentials: 0,
        consents: 0,
        invocations: 0,
        servers: 0,
      }),
    };
    const service = new AccountDeletionService(repository as never);

    await service.handle(EVENT);
    await expect(service.handle(EVENT)).resolves.toBeUndefined();
  });

  it.each([
    ['a missing user id', { eventId: 'e', deletedAt: EVENT.deletedAt }],
    ['a bad timestamp', { ...EVENT, deletedAt: 'yesterday' }],
    ['a non-object payload', 'user.deleted'],
  ])('rejects %s without touching data', async (_label, payload) => {
    const repository = { ...extras(), deleteAllForUser: vi.fn() };

    await expect(new AccountDeletionService(repository as never).handle(payload)).rejects.toThrow(
      'Invalid user deletion event',
    );
    expect(repository.deleteAllForUser).not.toHaveBeenCalled();
  });

  it('deletes the audit in batches first, then the rest, then anonymises admin references', async () => {
    const repository = {
      ...extras(),
      deleteAllForUser: vi.fn().mockResolvedValue({
        installs: 0,
        credentials: 0,
        consents: 0,
        invocations: 0,
        servers: 0,
      }),
    };
    await new AccountDeletionService(repository as never).handle(EVENT);
    expect(repository.deleteInvocationsInBatches).toHaveBeenCalledWith('user-secret-id', 1000, 500);
    const placeholder = repository.anonymiseAdminReferences.mock.calls[0]?.[1] as string;
    expect(repository.anonymiseAdminReferences).toHaveBeenCalledWith(
      'user-secret-id',
      expect.stringMatching(/^deleted:[0-9a-f-]{36}$/u),
    );
    expect(placeholder).not.toContain('user-secret-id');
    expect(repository.deleteInvocationsInBatches.mock.invocationCallOrder[0]).toBeLessThan(
      repository.deleteAllForUser.mock.invocationCallOrder[0]!,
    );
    expect(repository.deleteAllForUser.mock.invocationCallOrder[0]).toBeLessThan(
      repository.anonymiseAdminReferences.mock.invocationCallOrder[0]!,
    );
  });

  it('accepts the repeated event of round 1 and 2 (same event id) and does the same cheap work', async () => {
    const repository = {
      ...extras(),
      deleteAllForUser: vi.fn().mockResolvedValue({
        installs: 0,
        credentials: 0,
        consents: 0,
        invocations: 0,
        servers: 0,
      }),
    };
    const service = new AccountDeletionService(repository as never);
    await expect(service.handle({ ...EVENT, round: 1 })).resolves.toBeUndefined();
    await expect(service.handle({ ...EVENT, round: 2 })).resolves.toBeUndefined();
    expect(repository.deleteAllForUser).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['the batched audit delete', 'deleteInvocationsInBatches'],
    ['the main deletion', 'deleteAllForUser'],
    ['the admin anonymisation', 'anonymiseAdminReferences'],
  ])('fails the event (so the broker delivers it again) when %s fails', async (_label, method) => {
    const repository = {
      ...extras(),
      deleteAllForUser: vi.fn().mockResolvedValue({
        installs: 0,
        credentials: 0,
        consents: 0,
        invocations: 0,
        servers: 0,
      }),
    } as Record<string, ReturnType<typeof vi.fn>>;
    repository[method]!.mockRejectedValue(new Error('db down'));
    await expect(new AccountDeletionService(repository as never).handle(EVENT)).rejects.toThrow(
      'db down',
    );
  });

  it('fails the event, before anything else, when the audit is not fully deleted within its cap', async () => {
    const repository = {
      ...extras(),
      deleteAllForUser: vi.fn(),
    };
    repository.deleteInvocationsInBatches.mockResolvedValue({ removed: 500000, complete: false });
    await expect(new AccountDeletionService(repository as never).handle(EVENT)).rejects.toThrow(
      'Invocation audit not fully deleted',
    );
    expect(repository.deleteAllForUser).not.toHaveBeenCalled();
  });
});
