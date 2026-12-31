import { ResearchJobRemoval, ResearchJobStatus } from '../../../generated/prisma';
import {
  DEEP_JOB_ADMITTING_STAGE,
  DEEP_JOB_RELEASING_STAGE,
} from '../constants/deep-admission.constants';
import { DEEP_DELETED_REPORT_MARK } from '../constants/deep-price-policy.constants';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { dueJob } from '../utilities/deep-job-queries.utility';
import { knownPricePolicy } from '../utilities/deep-price-policy.utility';
import { whereOf } from './deep-where';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const row = (id: string, stage: string | null) => ({ id, stage, runId: `run-${id}` });

function makeRepository() {
  const job = {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
    update: vi.fn(),
    count: vi.fn(),
  };
  const tx = {
    $executeRaw: vi.fn(),
    researchJob: job,
    researchCostEntry: { updateMany: vi.fn(), deleteMany: vi.fn() },
    researchRun: { deleteMany: vi.fn(), updateMany: vi.fn() },
    researchJobSource: { deleteMany: vi.fn() },
    researchReportRevision: { deleteMany: vi.fn() },
    researchReportTranslation: { deleteMany: vi.fn() },
    researchJobCharge: { deleteMany: vi.fn() },
  };
  const prisma = {
    researchJob: job,
    $transaction: vi.fn(async (work: (client: typeof tx) => unknown) => work(tx)),
  };
  return { repository: new ResearchJobRepository(prismaDouble(prisma)), job, tx };
}

const activation = {
  jobId: 'j1',
  billing: 'INCLUDED',
  size: 'STANDARD',
  priceMicroUsd: 0,
  caps: { maxQueries: 10, maxPages: 20, maxMinutes: 5, maxCostMicroUsd: null },
  reserveMicroUsd: 500,
  planSlug: 'pro',
  now: new Date('2026-12-17T10:00:00Z'),
  expiresAt: new Date('2026-12-18T10:00:00Z'),
};

describe('the job table guards that keep the money safe', () => {
  it('activates only a row still pending, and touches the cost row only for the winner', async () => {
    const { repository, job, tx } = makeRepository();
    job.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(repository.activate(activation as never)).resolves.toBe(false);
    expect(job.updateMany.mock.calls[0]?.[0].where).toEqual({
      id: 'j1',
      stage: DEEP_JOB_ADMITTING_STAGE,
    });
    expect(tx.researchCostEntry.updateMany).not.toHaveBeenCalled();

    job.updateMany.mockResolvedValueOnce({ count: 1 });
    job.findFirst.mockResolvedValueOnce({ runId: 'run-1' });
    await expect(repository.activate(activation as never)).resolves.toBe(true);
    expect(tx.researchCostEntry.updateMany).toHaveBeenCalledTimes(1);
  });

  it('discards only a pending row, with its run and cost row, and nothing else', async () => {
    const { repository, job, tx } = makeRepository();
    job.findFirst.mockResolvedValueOnce(null);
    await expect(repository.discardPending('j1')).resolves.toBe(false);
    expect(job.delete).not.toHaveBeenCalled();

    job.findFirst.mockResolvedValueOnce(row('j1', DEEP_JOB_ADMITTING_STAGE));
    job.delete.mockResolvedValueOnce(row('j1', DEEP_JOB_ADMITTING_STAGE));
    await expect(repository.discardPending('j1')).resolves.toBe(true);
    expect(job.delete).toHaveBeenCalledWith({ where: { id: 'j1' } });
    expect(tx.researchRun.deleteMany).toHaveBeenCalledWith({ where: { id: 'run-j1' } });
    expect(tx.researchCostEntry.deleteMany).toHaveBeenCalledTimes(1);
  });

  it('claims a stale start with one conditional write, and returns the rows it won or already owns', async () => {
    const { repository, job } = makeRepository();
    job.findMany.mockResolvedValue([
      row('mine', DEEP_JOB_ADMITTING_STAGE),
      row('lost', DEEP_JOB_ADMITTING_STAGE),
      row('again', DEEP_JOB_RELEASING_STAGE),
    ]);
    job.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });

    const claimed = await repository.claimStalePending(new Date(), 10);

    expect(claimed.map((claim) => claim.id)).toEqual(['mine', 'again']);
    expect(job.updateMany).toHaveBeenCalledTimes(2);
    expect(job.updateMany.mock.calls[0]?.[0]).toEqual({
      where: { id: 'mine', stage: DEEP_JOB_ADMITTING_STAGE },
      data: { stage: DEEP_JOB_RELEASING_STAGE },
    });
  });

  it('records a settlement once: the second writer finds settledAt already set', async () => {
    const { repository, job } = makeRepository();
    job.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });

    await expect(repository.markSettled('j1', new Date())).resolves.toBe(true);
    await expect(repository.markSettled('j1', new Date())).resolves.toBe(false);
    expect(job.updateMany.mock.calls[0]?.[0].where).toEqual({ id: 'j1', settledAt: null });
  });

  it('notes a failed settlement try only on a job that is still owed', async () => {
    const { repository, job } = makeRepository();
    const now = new Date();
    await repository.noteSettleTry('j1', now);

    expect(job.updateMany).toHaveBeenCalledWith({
      where: { id: 'j1', settledAt: null },
      data: { leaseUntil: now },
    });
  });

  it('lists owed settlements never-tried first, then oldest; only ended jobs', async () => {
    const { repository, job } = makeRepository();
    job.findMany.mockResolvedValue([]);
    await repository.unsettled(5);

    const query = job.findMany.mock.calls[0]?.[0];
    expect(query.where.settledAt).toBeNull();
    expect(query.where.status.in).not.toContain(ResearchJobStatus.RUNNING);
    expect(query.orderBy).toEqual([
      { leaseUntil: { sort: 'asc', nulls: 'first' } },
      { finishedAt: 'asc' },
    ]);
    expect(query.take).toBe(5);
  });

  it('reports when the oldest owed job ended, or null when nothing is owed', async () => {
    const { repository, job } = makeRepository();
    job.findFirst.mockResolvedValueOnce(null);
    await expect(repository.oldestUnsettledSince()).resolves.toBeNull();

    const finished = new Date('2026-12-17T09:00:00Z');
    job.findFirst.mockResolvedValueOnce({ finishedAt: finished });
    await expect(repository.oldestUnsettledSince()).resolves.toBe(finished);
  });

  it('cancels a WRITING job only for its owner and releases its reserve', async () => {
    const { repository, job } = makeRepository();
    job.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(repository.cancelWriting('j1', 'u2', 'user', new Date())).resolves.toBe(false);
    expect(job.updateMany.mock.calls[0]?.[0].where).toEqual({
      id: 'j1',
      userId: 'u2',
      status: ResearchJobStatus.WRITING,
      ...(await whereOf(knownPricePolicy())),
    });
    expect(job.updateMany.mock.calls[0]?.[0].data.reservedMicroUsd).toBe(0n);
  });

  it('wipes a finished job for its owner and keeps the counters', async () => {
    const { repository, job, tx } = makeRepository();
    job.findFirst.mockResolvedValueOnce(null);
    await expect(repository.softDelete('j1', 'u1', new Date())).resolves.toBe(false);

    job.findFirst.mockResolvedValueOnce(row('j1', null));
    job.updateMany.mockResolvedValue({ count: 1 });
    job.findMany.mockResolvedValue([{ id: 'j1', runId: 'run-1' }]);
    await expect(repository.softDelete('j1', 'u1', new Date())).resolves.toBe(true);
    const [hidden, marked] = job.updateMany.mock.calls.map((call) => call[0]);
    expect(hidden.data).toMatchObject({ topic: '', removal: ResearchJobRemoval.OWNER });
    expect(hidden.data).not.toHaveProperty('queriesUsed');
    expect(hidden.data).not.toHaveProperty('reportMarkdown');
    expect(marked.data).toEqual({ reportMarkdown: DEEP_DELETED_REPORT_MARK });
    expect(tx.researchJobSource.deleteMany).toHaveBeenCalledTimes(1);
    expect(tx.researchRun.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['run-1'] } },
      data: { intent: '', bundle: {}, errorMessage: null },
    });
  });

  it('writes no text back onto a removed job', async () => {
    const { repository, job } = makeRepository();

    await repository.setThread('j1', 'u1', 't1');
    await repository.saveReport('j1', {} as never, 1);

    for (const [call] of job.updateMany.mock.calls) {
      expect(call.where).toMatchObject({ id: 'j1', deletedAt: null });
    }
    expect(job.updateMany).toHaveBeenCalledTimes(2);
  });

  it('changes nothing more when another request removed the job first', async () => {
    const { repository, job, tx } = makeRepository();
    job.findFirst.mockResolvedValueOnce(row('j1', null));
    job.updateMany.mockResolvedValue({ count: 0 });

    await expect(repository.softDelete('j1', 'u1', new Date())).resolves.toBe(false);
    expect(job.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.researchRun.updateMany).not.toHaveBeenCalled();
    expect(tx.researchJobSource.deleteMany).not.toHaveBeenCalled();
  });
});

describe('the claim and the retention sweep, as the database is asked today', () => {
  const now = new Date('2026-12-20T12:00:00.000Z');
  const lease = new Date('2026-12-20T12:01:00.000Z');
  const cutoff = new Date('2026-12-20T11:30:00.000Z');

  it('asks once for the oldest due job, whatever the plan', async () => {
    const { repository, job } = makeRepository();
    job.count.mockResolvedValue(0);
    job.findFirst.mockResolvedValueOnce({ id: 'j1', leaseToken: null });
    job.update.mockResolvedValueOnce({ id: 'j1' });

    await repository.claimNext('token', now, lease, 3);

    expect(job.findFirst.mock.calls.map((call) => call[0])).toEqual([
      { where: await whereOf(dueJob(now)), orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
    ]);
    expect(job.update.mock.calls[0]?.[0].where).toEqual({ id: 'j1' });
  });

  it('claims nothing when every slot is held', async () => {
    const { repository, job } = makeRepository();
    job.count.mockResolvedValue(3);

    await expect(repository.claimNext('token', now, lease, 3)).resolves.toBeNull();
    expect(job.findFirst).not.toHaveBeenCalled();
  });

  it('empties only settled jobs that finished before the cutoff, and never deletes a row', async () => {
    const { repository, job } = makeRepository();
    // A row the account erasure marked is left alone.
    const expired = {
      settledAt: { not: null },
      deletedAt: null,
      removal: null,
      OR: [
        { reportExpiresAt: { lte: now } },
        { reportExpiresAt: null, reportRetentionDays: null, finishedAt: { lt: cutoff } },
      ],
    };
    job.findMany.mockResolvedValue([
      { id: 'j1', runId: 'run-1' },
      { id: 'j2', runId: 'run-2' },
    ]);
    job.updateMany.mockResolvedValue({ count: 2 });

    await expect(repository.emptyExpired(cutoff, now, 25)).resolves.toBe(2);

    expect(job.findMany.mock.calls[0]?.[0]).toMatchObject({ where: expired, take: 25 });
    expect(job.updateMany.mock.calls[0]?.[0].where).toEqual({
      id: { in: ['j1', 'j2'] },
      ...expired,
    });
    expect(job.deleteMany).not.toHaveBeenCalled();
    expect(job.delete).not.toHaveBeenCalled();
  });

  it('writes nothing when no job has expired and no kept job is settled', async () => {
    const { repository, job, tx } = makeRepository();
    job.findMany.mockResolvedValue([]);

    await expect(repository.emptyExpired(cutoff, now, 25)).resolves.toBe(0);
    await expect(repository.deleteSettledOfGoneAccounts(25)).resolves.toBe(0);
    expect(job.updateMany).not.toHaveBeenCalled();
    expect(job.deleteMany).not.toHaveBeenCalled();
    expect(tx.researchJobCharge.deleteMany).not.toHaveBeenCalled();
  });
});
