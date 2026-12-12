import { ACCOUNT_DELETION_BATCH_SIZE } from '../../constants/account-deletion.constants';
import { AccountDeletionRepository } from '../account-deletion.repository';

type Row = { id: string; listingId?: string };
type Table = {
  findMany: ReturnType<typeof vi.fn>;
  deleteMany: ReturnType<typeof vi.fn>;
  updateMany: ReturnType<typeof vi.fn>;
};

function table(seed: Row[] = []): Table {
  let owned = [...seed];
  const drop = (ids: string[]): number => {
    const before = owned.length;
    owned = owned.filter((row) => !ids.includes(row.id));
    return before - owned.length;
  };
  return {
    findMany: vi.fn(async (args: { take?: number }) => owned.slice(0, args.take ?? owned.length)),
    deleteMany: vi.fn(async (args: { where: { id?: { in: string[] } } }) => ({
      count: drop(args.where.id?.in ?? []),
    })),
    updateMany: vi.fn(async (args: { where: { id?: { in: string[] } } }) => ({
      count: drop(args.where.id?.in ?? []),
    })),
  };
}

function rows(...ids: string[]): Row[] {
  return ids.map((id) => ({ id }));
}

const NAMES = [
  'terminalCommand',
  'device',
  'routineSecret',
  'scheduledCommand',
  'refreshToken',
  'localRepo',
  'fileWatchEvent',
  'runnerCredential',
  'agentSession',
  'pairingRequest',
  'deviceCodeRequest',
  'capabilityInvocation',
  'recipeRun',
  'recipeRunStep',
  'recipe',
  'activityMemoryEntry',
  'agentSuggestion',
  'marketplaceInstall',
  'marketplaceListing',
  'organization',
  'accessPolicy',
  'organizationMember',
] as const;

function build(seed: Partial<Record<(typeof NAMES)[number], Row[]>> = {}) {
  const tables = Object.fromEntries(NAMES.map((name) => [name, table(seed[name])])) as Record<
    (typeof NAMES)[number],
    Table
  >;
  return { tables, repository: new AccountDeletionRepository(tables as never) };
}

describe('Agent AccountDeletionRepository', () => {
  it('deletes a command batch by id and user together', async () => {
    const { tables, repository } = build({ terminalCommand: rows('c1', 'c2') });

    const ids = await repository.takeCommandIds('user-1');
    const removed = await repository.deleteCommands('user-1', ids);

    expect(tables.terminalCommand.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-1' } }),
    );
    expect(tables.terminalCommand.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['c1', 'c2'] }, userId: 'user-1' },
    });
    expect(removed).toBe(2);
  });

  it('removes a device batch children first: secrets, routines, tokens, then the device', async () => {
    const { tables, repository } = build({ device: rows('d1') });

    const counts = await repository.deleteDevices('user-1', ['d1']);

    expect(tables.routineSecret.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', routine: { deviceId: { in: ['d1'] } } },
    });
    expect(tables.scheduledCommand.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', deviceId: { in: ['d1'] } },
    });
    expect(tables.refreshToken.deleteMany).toHaveBeenCalledWith({
      where: { deviceId: { in: ['d1'] } },
    });
    expect(tables.device.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['d1'] }, userId: 'user-1' },
    });
    const order = [
      tables.routineSecret,
      tables.scheduledCommand,
      tables.refreshToken,
      tables.device,
    ].map((entry) => entry.deleteMany.mock.invocationCallOrder[0] ?? 0);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(counts.devices).toBe(1);
  });

  it('looks every remaining table up by the event user id only', async () => {
    const { tables, repository } = build();

    await repository.deleteRemaining('user-1');

    for (const name of [
      'routineSecret',
      'scheduledCommand',
      'localRepo',
      'fileWatchEvent',
      'runnerCredential',
      'agentSession',
      'capabilityInvocation',
      'recipeRun',
      'recipe',
      'activityMemoryEntry',
      'agentSuggestion',
      'marketplaceInstall',
      'organizationMember',
    ] as const) {
      expect(tables[name].findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: 'user-1' } }),
      );
    }
    expect(tables.pairingRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { approvedByUserId: 'user-1' } }),
    );
    expect(tables.deviceCodeRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { approvedByUserId: 'user-1' } }),
    );
    expect(tables.marketplaceListing.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { publisherUserId: 'user-1' } }),
    );
    expect(tables.capabilityInvocation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { reviewedBy: 'user-1' } }),
    );
  });

  it('removes recipe steps before their runs and runs before recipes', async () => {
    const { tables, repository } = build({ recipeRun: rows('r1'), recipe: rows('p1') });

    const counts = await repository.deleteRemaining('user-1');

    expect(tables.recipeRunStep.deleteMany).toHaveBeenCalledWith({
      where: { recipeRunId: { in: ['r1'] } },
    });
    const order = [tables.recipeRunStep, tables.recipeRun, tables.recipe].map(
      (entry) => entry.deleteMany.mock.invocationCallOrder[0] ?? 0,
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(counts).toMatchObject({ recipeRuns: 1, recipes: 1 });
  });

  it("strips the user's review stamp from other people's invocations without deleting them", async () => {
    const { tables, repository } = build({ capabilityInvocation: rows('i1') });
    tables.capabilityInvocation.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'i9' }])
      .mockResolvedValue([]);

    const counts = await repository.deleteRemaining('user-1');

    expect(tables.capabilityInvocation.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['i9'] }, reviewedBy: 'user-1' },
      data: { reviewedBy: null },
    });
    expect(counts.reviewStamps).toBe(0);
  });

  it('counts a marketplace install out of its listing and deletes the user listings', async () => {
    const { tables, repository } = build({
      marketplaceInstall: [{ id: 'n1', listingId: 'l1' }],
      marketplaceListing: rows('mine'),
    });

    const counts = await repository.deleteRemaining('user-1');

    expect(tables.marketplaceListing.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['l1'] }, installs: { gt: 0 } },
      data: { installs: { decrement: 1 } },
    });
    expect(tables.marketplaceListing.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['mine'] }, publisherUserId: 'user-1' },
    });
    expect(counts).toMatchObject({ installs: 1, listings: 1 });
  });

  it('deletes only organizations the user is alone in, with their access policies', async () => {
    const { tables, repository } = build({ organization: rows('org-1') });
    tables.organization.findMany.mockResolvedValueOnce([{ id: 'org-1' }]).mockResolvedValueOnce([]);

    const counts = await repository.deleteRemaining('user-1');

    const alone = { members: { some: { userId: 'user-1' }, none: { userId: { not: 'user-1' } } } };
    expect(tables.organization.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: alone }),
    );
    expect(tables.organization.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['org-1'] }, ...alone },
    });
    expect(tables.accessPolicy.deleteMany).toHaveBeenCalledWith({
      where: { orgId: { in: ['org-1'] } },
    });
    expect(counts.organizations).toBe(1);
  });

  it('keeps access policies of an organization that survived because someone joined', async () => {
    const { tables, repository } = build();
    tables.organization.findMany
      .mockResolvedValueOnce([{ id: 'org-1' }])
      .mockResolvedValueOnce([{ id: 'org-1' }])
      .mockResolvedValue([]);
    tables.organization.deleteMany.mockResolvedValueOnce({ count: 0 });

    await repository.deleteRemaining('user-1');

    expect(tables.accessPolicy.deleteMany).toHaveBeenCalledWith({ where: { orgId: { in: [] } } });
  });

  it('removes the membership of the user in shared organizations and nothing else of theirs', async () => {
    const { tables, repository } = build({ organizationMember: rows('m1') });

    const counts = await repository.deleteRemaining('user-1');

    expect(tables.organizationMember.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['m1'] }, userId: 'user-1' },
    });
    expect(counts.memberships).toBe(1);
  });

  it('works through a large account in bounded batches', async () => {
    const ids = Array.from({ length: ACCOUNT_DELETION_BATCH_SIZE * 2 + 3 }, (_, i) => `a${i}`);
    const { tables, repository } = build({ activityMemoryEntry: rows(...ids) });

    const counts = await repository.deleteRemaining('user-1');

    expect(counts.activityEntries).toBe(ids.length);
    expect(tables.activityMemoryEntry.deleteMany).toHaveBeenCalledTimes(3);
  });

  it('a second run deletes nothing and succeeds', async () => {
    const { repository } = build({ agentSession: rows('s1'), recipe: rows('p1') });

    await repository.deleteRemaining('user-1');
    const second = await repository.deleteRemaining('user-1');

    expect(Object.values(second).every((count) => count === 0)).toBe(true);
  });

  it('propagates a database failure so the broker retries', async () => {
    const { tables, repository } = build({ agentSession: rows('s1') });
    tables.agentSession.deleteMany.mockRejectedValueOnce(new Error('connection lost'));

    await expect(repository.deleteRemaining('user-1')).rejects.toThrow('connection lost');
  });

  it('completes on the retry after a partial failure', async () => {
    const { tables, repository } = build({ agentSession: rows('s1'), recipe: rows('p1') });
    tables.recipe.deleteMany.mockRejectedValueOnce(new Error('connection lost'));

    await expect(repository.deleteRemaining('user-1')).rejects.toThrow('connection lost');
    const retry = await repository.deleteRemaining('user-1');

    expect(retry.recipes).toBe(1);
    expect(retry.sessions).toBe(0);
  });

  it('throws instead of silently stopping when the batch cap is reached', async () => {
    const { tables, repository } = build();
    tables.localRepo.findMany.mockResolvedValue(
      Array.from({ length: ACCOUNT_DELETION_BATCH_SIZE }, (_, i) => ({ id: `x${i}` })),
    );
    tables.localRepo.deleteMany.mockResolvedValue({ count: ACCOUNT_DELETION_BATCH_SIZE });

    await expect(repository.deleteRemaining('user-1')).rejects.toThrow(
      'Account deletion batch limit reached',
    );
  });
});
