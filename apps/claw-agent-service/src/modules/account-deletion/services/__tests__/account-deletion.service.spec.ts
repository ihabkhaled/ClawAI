import { Logger } from '@nestjs/common';

import { AccountDeletionService } from '../account-deletion.service';

const EVENT = {
  eventId: 'event-1',
  userId: 'user-secret-id',
  deletedAt: '2026-12-12T10:00:00.000Z',
};

const REMAINING = {
  routines: 1,
  routineSecrets: 2,
  sessions: 3,
  repos: 4,
  fileEvents: 5,
  runnerCredentials: 1,
  pairingRequests: 0,
  deviceCodeRequests: 0,
  invocations: 6,
  reviewStamps: 0,
  recipeSteps: 7,
  recipeRuns: 2,
  recipes: 1,
  activityEntries: 9,
  suggestions: 1,
  listings: 1,
  installs: 1,
};

function build() {
  const repository = {
    takeCommandIds: vi.fn().mockResolvedValue([]),
    deleteCommands: vi.fn().mockResolvedValue(0),
    takeDeviceIds: vi.fn().mockResolvedValue([]),
    deleteDevices: vi
      .fn()
      .mockResolvedValue({ devices: 0, refreshTokens: 0, routines: 0, routineSecrets: 0 }),
    deleteRemaining: vi.fn().mockResolvedValue(REMAINING),
  };
  const organizations = {
    takeOrganizationIds: vi.fn().mockResolvedValue([]),
    leave: vi.fn().mockResolvedValue({ outcome: 'absent', policies: 0 }),
  };
  const cache = {
    clearInbox: vi.fn().mockResolvedValue(undefined),
    forgetRemoteTriggerKeysPage: vi.fn().mockResolvedValue({ cursor: '0', removed: 0 }),
    forgetCommandStreams: vi.fn().mockResolvedValue(undefined),
    revokeDevices: vi.fn().mockResolvedValue(undefined),
  };
  return {
    repository,
    cache,
    organizations,
    service: new AccountDeletionService(
      repository as never,
      cache as never,
      organizations as never,
    ),
  };
}

describe('Agent AccountDeletionService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('purges only the user named in the event, in Redis and in the database', async () => {
    const { service, repository, cache } = build();

    await service.handle({ ...EVENT, round: 1 });

    expect(cache.clearInbox).toHaveBeenCalledWith('user-secret-id');
    expect(cache.forgetRemoteTriggerKeysPage).toHaveBeenCalledWith('user-secret-id', '0');
    expect(repository.takeCommandIds).toHaveBeenCalledWith('user-secret-id');
    expect(repository.takeDeviceIds).toHaveBeenCalledWith('user-secret-id');
    expect(repository.deleteRemaining).toHaveBeenCalledWith('user-secret-id');
  });

  it('forgets the live output of a command batch before the rows that name it go', async () => {
    const { service, repository, cache } = build();
    repository.takeCommandIds.mockResolvedValueOnce(['c1', 'c2']);
    repository.deleteCommands.mockResolvedValueOnce(2);

    await service.handle(EVENT);

    expect(cache.forgetCommandStreams).toHaveBeenCalledWith(['c1', 'c2']);
    expect(repository.deleteCommands).toHaveBeenCalledWith('user-secret-id', ['c1', 'c2']);
    expect(cache.forgetCommandStreams.mock.invocationCallOrder[0]).toBeLessThan(
      repository.deleteCommands.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('revokes a device batch before deleting it', async () => {
    const { service, repository, cache } = build();
    repository.takeDeviceIds.mockResolvedValueOnce(['d1']);
    repository.deleteDevices.mockResolvedValueOnce({
      devices: 1,
      refreshTokens: 2,
      routines: 1,
      routineSecrets: 1,
    });

    await service.handle(EVENT);

    expect(cache.revokeDevices).toHaveBeenCalledWith(['d1']);
    expect(repository.deleteDevices).toHaveBeenCalledWith('user-secret-id', ['d1']);
    expect(cache.revokeDevices.mock.invocationCallOrder[0]).toBeLessThan(
      repository.deleteDevices.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('logs the event id, round and counts but never the account id', async () => {
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((message: unknown) => {
      lines.push(String(message));
    });
    const { service } = build();

    await service.handle({ ...EVENT, round: 2 });

    const text = lines.join('\n');
    expect(text).toContain('event=event-1');
    expect(text).toContain('round=2');
    expect(text).toContain('sessions=3');
    expect(text).not.toContain('user-secret-id');
  });

  it('leaves each organization of the user and logs only counts of the hand-over', async () => {
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((message: unknown) => {
      lines.push(String(message));
    });
    const { service, organizations } = build();
    organizations.takeOrganizationIds.mockResolvedValueOnce(['org-a', 'org-b', 'org-c', 'org-d']);
    organizations.leave
      .mockResolvedValueOnce({ outcome: 'promoted', policies: 0 })
      .mockResolvedValueOnce({ outcome: 'deleted', policies: 3 })
      .mockResolvedValueOnce({ outcome: 'left', policies: 0 })
      .mockResolvedValueOnce({ outcome: 'absent', policies: 0 });

    await service.handle(EVENT);

    expect(organizations.leave.mock.calls).toEqual([
      ['org-a', 'user-secret-id'],
      ['org-b', 'user-secret-id'],
      ['org-c', 'user-secret-id'],
      ['org-d', 'user-secret-id'],
    ]);
    const text = lines.join('\n');
    expect(text).toContain('organizations=1');
    expect(text).toContain('organizationPolicies=3');
    expect(text).toContain('memberships=2');
    expect(text).toContain('ownersPromoted=1');
    expect(text).not.toContain('org-a');
    expect(text).not.toContain('user-secret-id');
  });

  it('leaves the organizations after the rest of the data is gone', async () => {
    const { service, repository, organizations } = build();
    organizations.takeOrganizationIds.mockResolvedValueOnce(['org-a']);
    organizations.leave.mockResolvedValueOnce({ outcome: 'left', policies: 0 });

    await service.handle(EVENT);

    expect(repository.deleteRemaining.mock.invocationCallOrder[0]).toBeLessThan(
      organizations.leave.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('lets an organization failure propagate so the broker retries the whole event', async () => {
    const { service, organizations } = build();
    organizations.takeOrganizationIds.mockResolvedValueOnce(['org-a']);
    organizations.leave.mockRejectedValueOnce(new Error('db down'));

    await expect(service.handle(EVENT)).rejects.toThrow('db down');
  });

  it('throws on a hand-over conflict so the broker retries instead of dropping the owner', async () => {
    const { service, organizations } = build();
    organizations.takeOrganizationIds.mockResolvedValueOnce(['org-a']);
    organizations.leave.mockResolvedValueOnce({ outcome: 'conflict', policies: 0 });

    await expect(service.handle(EVENT)).rejects.toThrow('no successor to promote');
  });

  it('repeats the event with nothing promoted the second time', async () => {
    const { service, organizations } = build();
    organizations.takeOrganizationIds.mockResolvedValueOnce(['org-a']).mockResolvedValue([]);
    organizations.leave.mockResolvedValueOnce({ outcome: 'promoted', policies: 0 });

    await service.handle(EVENT);
    await expect(service.handle({ ...EVENT, round: 1 })).resolves.toBeUndefined();
    await expect(service.handle({ ...EVENT, round: 2 })).resolves.toBeUndefined();

    expect(organizations.leave).toHaveBeenCalledTimes(1);
  });

  it('is a no-op the second time: nothing is found and it still succeeds', async () => {
    const { service, repository } = build();
    repository.takeCommandIds.mockResolvedValueOnce(['c1']).mockResolvedValue([]);
    repository.deleteCommands.mockResolvedValueOnce(1);

    await service.handle(EVENT);
    await expect(service.handle(EVENT)).resolves.toBeUndefined();
    expect(repository.deleteCommands).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a missing user id', { eventId: 'e', deletedAt: EVENT.deletedAt }],
    ['an empty user id', { ...EVENT, userId: '' }],
    ['a bad timestamp', { ...EVENT, deletedAt: 'yesterday' }],
    ['a bad round', { ...EVENT, round: -1 }],
    ['a non-object payload', 'user.deleted'],
    ['a missing payload', undefined],
  ])('rejects %s without touching data', async (_label, payload) => {
    const { service, repository, cache } = build();

    await expect(service.handle(payload)).rejects.toThrow('Invalid user deletion event');
    expect(cache.clearInbox).not.toHaveBeenCalled();
    expect(repository.deleteRemaining).not.toHaveBeenCalled();
  });

  it('lets a Redis failure propagate and deletes no rows after it', async () => {
    const { service, repository, cache } = build();
    cache.clearInbox.mockRejectedValue(new Error('redis down'));

    await expect(service.handle(EVENT)).rejects.toThrow('redis down');
    expect(repository.deleteRemaining).not.toHaveBeenCalled();
  });

  it('lets a repository failure propagate so the broker retries', async () => {
    const { service, repository } = build();
    repository.deleteRemaining.mockRejectedValue(new Error('db down'));

    await expect(service.handle(EVENT)).rejects.toThrow('db down');
  });

  it('finishes on the retry after a partial failure, with command output still findable', async () => {
    const { service, repository, cache } = build();
    repository.takeCommandIds.mockResolvedValue(['c1']);
    repository.deleteCommands.mockRejectedValueOnce(new Error('db down')).mockResolvedValue(1);

    await expect(service.handle(EVENT)).rejects.toThrow('db down');
    repository.takeCommandIds.mockResolvedValueOnce(['c1']).mockResolvedValue([]);
    await expect(service.handle(EVENT)).resolves.toBeUndefined();

    expect(cache.forgetCommandStreams).toHaveBeenCalledTimes(2);
    expect(repository.deleteRemaining).toHaveBeenCalledTimes(1);
  });

  it('throws instead of silently stopping when the batch cap is reached', async () => {
    const { service, repository } = build();
    repository.takeCommandIds.mockResolvedValue(Array.from({ length: 500 }, (_, i) => `c${i}`));
    repository.deleteCommands.mockResolvedValue(500);

    await expect(service.handle(EVENT)).rejects.toThrow('Account deletion batch limit reached');
  });

  it('sweeps remote-trigger keys page by page until the scan completes', async () => {
    const { service, cache } = build();
    cache.forgetRemoteTriggerKeysPage
      .mockResolvedValueOnce({ cursor: '7', removed: 2 })
      .mockResolvedValueOnce({ cursor: '0', removed: 1 });

    await service.handle(EVENT);

    expect(cache.forgetRemoteTriggerKeysPage).toHaveBeenNthCalledWith(2, 'user-secret-id', '7');
  });

  it('throws when a key scan never completes', async () => {
    const { service, cache } = build();
    cache.forgetRemoteTriggerKeysPage.mockResolvedValue({ cursor: '5', removed: 0 });

    await expect(service.handle(EVENT)).rejects.toThrow('Account deletion scan limit reached');
  });
});
