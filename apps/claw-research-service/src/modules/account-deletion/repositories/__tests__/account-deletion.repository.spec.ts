import { ResearchCostOrigin } from '../../../../generated/prisma';
import { ACCOUNT_DELETION_BATCH_SIZE } from '../../constants/account-deletion.constants';
import { AccountDeletionRepository } from '../account-deletion.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

type Row = { id: string; origin?: ResearchCostOrigin };
type Table = {
  findMany: ReturnType<typeof vi.fn>;
  deleteMany: ReturnType<typeof vi.fn>;
  updateMany: ReturnType<typeof vi.fn>;
};

/** A table whose rows leave the "owned by the user" set once they are deleted or re-keyed. */
function table(seed: Row[] = []): Table {
  let owned = [...seed];
  const drop = (ids: string[]): number => {
    const before = owned.length;
    owned = owned.filter((row) => !ids.includes(row.id));
    return before - owned.length;
  };
  return {
    findMany: vi.fn(async (args: { take: number }) => owned.slice(0, args.take)),
    deleteMany: vi.fn(async (args: { where: { id?: { in: string[] } } }) => ({
      count: drop(args.where.id?.in ?? []),
    })),
    updateMany: vi.fn(async (args: { where: { id?: string } }) => ({
      count: args.where.id === undefined ? 0 : drop([args.where.id]),
    })),
  };
}

function rows(...ids: string[]): Row[] {
  return ids.map((id) => ({ id }));
}

function build(seed: Record<string, Row[]> = {}) {
  const tables = {
    researchClaim: table(seed['researchClaim']),
    researchClaimEvidence: table(),
    researchSource: table(seed['researchSource']),
    researchRun: table(seed['researchRun']),
    researchJob: table(seed['researchJob']),
    researchJobSource: table(),
    researchJobCharge: table(),
    researchReportRevision: table(),
    researchReportTranslation: table(),
    researchTranslationSpend: table(),
    runtimeCrawlRun: table(seed['runtimeCrawlRun']),
    runtimeCrawlPage: table(),
    searchRun: table(seed['searchRun']),
    fetchJob: table(seed['fetchJob']),
    researchCostEntry: table(seed['researchCostEntry']),
    researchMediaTranscription: table(seed['researchMediaTranscription']),
    runtimeCrawlConfig: table(),
    researchJobConfig: table(),
    researchJobPlanLimit: table(),
    researchGovernanceConfig: table(),
    researchPlanLimit: table(),
    tunableSetting: table(),
    tunableSettingHistory: table(),
  };
  const prisma: Record<string, unknown> = {
    ...tables,
    // Both forms Prisma offers: a list of operations, or a callback given the client.
    $transaction: vi.fn(
      async (work: Array<Promise<unknown>> | ((tx: unknown) => Promise<unknown>)) =>
        Array.isArray(work) ? Promise.all(work) : work(prisma),
    ),
  };
  return { tables, prisma, repository: new AccountDeletionRepository(prismaDouble(prisma)) };
}

describe('Research AccountDeletionRepository', () => {
  it('looks every user table up by the event user id only', async () => {
    const { tables, repository } = build();

    await repository.deleteAllForUser('user-1');

    for (const name of [
      'researchClaim',
      'researchSource',
      'researchRun',
      'researchJob',
      'runtimeCrawlRun',
      'searchRun',
      'fetchJob',
      'researchCostEntry',
      'researchMediaTranscription',
    ] as const) {
      expect(tables[name].findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ userId: 'user-1' }) }),
      );
    }
  });

  it('deletes by id and user together and removes children before their parents', async () => {
    const { tables, repository } = build({
      researchClaim: rows('c1', 'c2'),
      researchJob: rows('j1'),
      runtimeCrawlRun: rows('r1'),
      researchRun: rows('run1'),
    });

    const counts = await repository.deleteAllForUser('user-1');

    expect(tables.researchClaimEvidence.deleteMany).toHaveBeenCalledWith({
      where: { claimId: { in: ['c1', 'c2'] } },
    });
    expect(tables.researchClaim.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['c1', 'c2'] }, userId: 'user-1' },
    });
    expect(tables.researchJobSource.deleteMany).toHaveBeenCalledWith({
      where: { jobId: { in: ['j1'] } },
    });
    expect(tables.researchJobCharge.deleteMany).toHaveBeenCalledWith({
      where: { jobId: { in: ['j1'] } },
    });
    expect(tables.researchJobCharge.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      tables.researchJob.deleteMany.mock.invocationCallOrder[0] ?? 0,
    );
    expect(tables.researchJob.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['j1'] }, userId: 'user-1' },
    });
    expect(tables.runtimeCrawlPage.deleteMany).toHaveBeenCalledWith({
      where: { runId: { in: ['r1'] } },
    });
    expect(tables.researchRun.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['run1'] }, userId: 'user-1' },
    });
    const evidenceFirst =
      (tables.researchClaimEvidence.deleteMany.mock.invocationCallOrder[0] ?? 0) <
      (tables.researchClaim.deleteMany.mock.invocationCallOrder[0] ?? 0);
    expect(evidenceFirst).toBe(true);
    expect(counts).toMatchObject({ claims: 2, jobs: 1, crawlRuns: 1, runs: 1 });
  });

  it('never touches the shared page cache or the search providers', async () => {
    const { prisma, repository } = build();

    await repository.deleteAllForUser('user-1');

    expect(prisma).not.toHaveProperty('pageCache');
    expect(prisma).not.toHaveProperty('searchProvider');
  });

  it('keeps the spend ledger but replaces the user id, thread and job reference', async () => {
    const { tables, repository } = build({
      researchCostEntry: [
        { id: 'e1', origin: ResearchCostOrigin.RUN },
        { id: 'e2', origin: ResearchCostOrigin.DIRECT },
      ],
      researchMediaTranscription: rows('t1'),
    });

    const counts = await repository.deleteAllForUser('user-1');

    expect(tables.researchCostEntry.deleteMany).not.toHaveBeenCalled();
    expect(tables.researchMediaTranscription.deleteMany).not.toHaveBeenCalled();
    const run = tables.researchCostEntry.updateMany.mock.calls[0]?.[0] as {
      where: unknown;
      data: Record<string, unknown>;
    };
    const direct = tables.researchCostEntry.updateMany.mock.calls[1]?.[0] as {
      where: unknown;
      data: Record<string, unknown>;
    };
    expect(run.where).toEqual({ id: 'e1', userId: 'user-1' });
    expect(run.data).toMatchObject({ threadId: null, jobRef: null });
    expect(String(run.data['userId'])).toMatch(/^deleted:/);
    expect(run.data).not.toHaveProperty('ledgerKey');
    expect(direct.data['ledgerKey']).toBe(`direct:${String(direct.data['userId'])}`);
    expect(JSON.stringify([run.data, direct.data])).not.toContain('user-1');
    expect(String(run.data['userId'])).not.toBe(String(direct.data['userId']));
    expect(counts).toMatchObject({ costEntriesAnonymised: 2, mediaTranscriptionsAnonymised: 1 });
  });

  it('clears the admin "last edited by" stamp only where it names the user', async () => {
    const { tables, repository } = build();

    await repository.deleteAllForUser('user-1');

    for (const name of [
      'runtimeCrawlConfig',
      'researchJobConfig',
      'researchJobPlanLimit',
      'researchGovernanceConfig',
      'researchPlanLimit',
    ] as const) {
      expect(tables[name].updateMany).toHaveBeenCalledWith({
        where: { updatedBy: 'user-1' },
        data: { updatedBy: null },
      });
    }
  });

  it('clears the settings registry actor ids (rule 76) and keeps the history rows', async () => {
    const { tables, repository } = build();

    await repository.deleteAllForUser('user-1');

    expect(tables.tunableSetting.updateMany).toHaveBeenCalledWith({
      where: { updatedByUserId: 'user-1' },
      data: { updatedByUserId: null },
    });
    expect(tables.tunableSettingHistory.updateMany).toHaveBeenCalledWith({
      where: { actorUserId: 'user-1' },
      data: { actorUserId: null },
    });
    expect(tables.tunableSettingHistory.deleteMany).not.toHaveBeenCalled();
  });

  it('works through a large account in bounded batches', async () => {
    const ids = Array.from({ length: ACCOUNT_DELETION_BATCH_SIZE * 2 + 7 }, (_, i) => `s${i}`);
    const { tables, repository } = build({ researchSource: rows(...ids) });

    const counts = await repository.deleteAllForUser('user-1');

    expect(counts.sources).toBe(ids.length);
    expect(tables.researchSource.deleteMany).toHaveBeenCalledTimes(3);
    for (const call of tables.researchSource.deleteMany.mock.calls) {
      const batch = (call[0] as { where: { id: { in: string[] } } }).where.id.in;
      expect(batch.length).toBeLessThanOrEqual(ACCOUNT_DELETION_BATCH_SIZE);
    }
  });

  it('a second run deletes nothing and succeeds', async () => {
    const { repository } = build({
      researchRun: rows('run1'),
      searchRun: rows('s1'),
      researchCostEntry: [{ id: 'e1', origin: ResearchCostOrigin.RUN }],
    });

    await repository.deleteAllForUser('user-1');
    const second = await repository.deleteAllForUser('user-1');

    expect(second).toMatchObject({
      runs: 0,
      searchRuns: 0,
      costEntriesAnonymised: 0,
      settingStamps: 0,
    });
  });

  it('propagates a database failure so the broker retries', async () => {
    const { tables, repository } = build({ researchRun: rows('run1') });
    tables.researchRun.deleteMany.mockRejectedValueOnce(new Error('connection lost'));

    await expect(repository.deleteAllForUser('user-1')).rejects.toThrow('connection lost');
  });

  it('completes on the retry after a partial failure', async () => {
    const { tables, repository } = build({ researchRun: rows('run1'), fetchJob: rows('f1') });
    tables.fetchJob.deleteMany.mockRejectedValueOnce(new Error('connection lost'));

    await expect(repository.deleteAllForUser('user-1')).rejects.toThrow('connection lost');
    const retry = await repository.deleteAllForUser('user-1');

    expect(retry.fetchJobs).toBe(1);
    expect(retry.runs).toBe(0);
  });

  it('throws instead of silently stopping when the batch cap is reached', async () => {
    const { tables, repository } = build();
    tables.searchRun.findMany.mockResolvedValue(
      Array.from({ length: ACCOUNT_DELETION_BATCH_SIZE }, (_, i) => ({ id: `x${i}` })),
    );
    tables.searchRun.deleteMany.mockResolvedValue({ count: ACCOUNT_DELETION_BATCH_SIZE });

    await expect(repository.deleteAllForUser('user-1')).rejects.toThrow(
      'Account deletion batch limit reached',
    );
  });
});
