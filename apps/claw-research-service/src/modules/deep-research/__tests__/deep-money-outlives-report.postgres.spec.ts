import { all } from '@prisma/orm-postgres/orm-client';
import { randomUUID } from 'node:crypto';

import { DeepResearchSettlement } from '@claw/shared-types';

import { type ResearchJob, ResearchJobRemoval, ResearchJobStatus } from '../../../generated/prisma';
import type { PrismaDatabase } from '../../../generated/prisma/client';
import { AccountDeletionRepository } from '../../account-deletion/repositories/account-deletion.repository';
import { DEEP_DELETED_REPORT_MARK } from '../constants/deep-price-policy.constants';
import { DeepReportSaveResult } from '../enums/deep-report-save-result.enum';
import { ResearchJobDashboardRepository } from '../repositories/research-job-dashboard.repository';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepJobSettlementService } from '../services/deep-job-settlement.service';
import { lineFactsOf } from '../utilities/deep-job-money.utility';
import { emptyPlanState } from '../utilities/deep-job-plan-state.utility';
import {
  addJob,
  bytesOf,
  connect,
  countCharges,
  countJobs,
  emptyJobs,
  jobById,
  minutes,
  NEWER,
  NOW,
} from './deep-price-policy-pg-harness';

/**
 * Money outlives the report: deleting a report, by its owner or by retention, never changes what the job owes and never
 * removes a money row. Real PostgreSQL, made-up rows, a THROWAWAY database only (every job in it is deleted).
 */
const URL = process.env['DEEP_PRICE_POLICY_PG_URL'];

describe.skipIf(URL === undefined)('the money of a job whose report is deleted', () => {
  let prisma: PrismaDatabase;
  let repo: ResearchJobRepository;
  const settle = vi.fn(async () => ({}));

  const settlement = (): DeepJobSettlementService =>
    new DeepJobSettlementService(repo, { settle } as never);
  const reported = (over: Parameters<typeof addJob>[1] = {}): Promise<ResearchJob> =>
    addJob(prisma, {
      status: ResearchJobStatus.COMPLETED,
      reportMarkdown: 'a private report',
      reportWordCount: 3,
      searchesAnswered: 2,
      queriesUsed: 2,
      costMicroUsd: 1234n,
      priceMicroUsd: 5000n,
      title: 'a private title',
      threadId: 'private-thread',
      finishedAt: minutes(-5),
      ...over,
    });
  const charge = (jobId: string): Promise<unknown> =>
    prisma.orm.public.ResearchJobCharge.create({
      jobId,
      operationId: randomUUID(),
      maxMicroUsd: 900n,
      costMicroUsd: 700n,
    });
  const countSources = async (): Promise<number> =>
    (await prisma.orm.public.ResearchJobSource.aggregate((agg) => ({ total: agg.count() }))).total;
  const read = async (id: string): Promise<ResearchJob> => jobById(prisma, id);

  beforeAll(() => {
    prisma = connect(URL as string);
    repo = new ResearchJobRepository(prisma as never);
  });
  beforeEach(async () => {
    settle.mockClear();
    await prisma.orm.public.ResearchJobCharge.where(all()).deleteAndCount();
    await emptyJobs(prisma);
  });
  afterAll(async () => {
    await prisma.orm.public.ResearchJobCharge.where(all()).deleteAndCount();
    await prisma.close();
  });

  it.each([ResearchJobStatus.COMPLETED, ResearchJobStatus.COMPLETED_PARTIAL])(
    'charges a %s job its owner deleted before it was settled, once',
    async (status) => {
      const job = await reported({ status });
      await charge(job.id);
      await expect(repo.softDelete(job.id, job.userId, NOW)).resolves.toBe(true);

      await expect(settlement().retryOwed()).resolves.toBe(1);
      await expect(settlement().retryOwed()).resolves.toBe(0);

      expect(settle).toHaveBeenCalledTimes(1);
      expect(settle).toHaveBeenCalledWith({
        userId: job.userId,
        requestId: job.requestKey,
        settlement: DeepResearchSettlement.CONSUME,
        spentMicroUsd: 1234,
      });
      expect(await read(job.id)).toMatchObject({
        reportMarkdown: DEEP_DELETED_REPORT_MARK,
        removal: ResearchJobRemoval.OWNER,
        priceMicroUsd: 5000n,
      });
      expect(JSON.stringify(await bytesOf(prisma, job.id))).not.toContain('private');
      await expect(countCharges(prisma, job.id)).resolves.toBe(1);
    },
  );

  it('charges a cancelled job that had searched, deleted before it was settled', async () => {
    const job = await reported({
      status: ResearchJobStatus.CANCELLED,
      reportMarkdown: null,
      searchCalls: 1,
    });
    await repo.softDelete(job.id, job.userId, NOW);
    await settlement().retryOwed();
    expect(settle).toHaveBeenCalledWith(
      expect.objectContaining({ settlement: DeepResearchSettlement.CONSUME, spentMicroUsd: 1234 }),
    );
  });

  it.each([null, ''])(
    'still gives back a deleted job that never had a report (%j)',
    async (reportMarkdown) => {
      const job = await reported({ reportMarkdown });
      await repo.softDelete(job.id, job.userId, NOW);
      await settlement().retryOwed();
      expect(settle).toHaveBeenCalledWith(
        expect.objectContaining({ settlement: DeepResearchSettlement.RELEASE }),
      );
      expect((await read(job.id)).reportMarkdown).toBe(reportMarkdown);
    },
  );

  const counted = {
    ...emptyPlanState(),
    pending: ['a private queued query'],
    used: ['a private used query'],
    searchUnits: { answered: 1, failed: 6 },
    optionWork: {
      MORE_LANGUAGES: {
        units: [
          {
            queries: [{ query: 'a private option query', language: 'fr' }],
            answered: 0,
            failed: 1,
          },
        ],
        started: 2,
        done: 0,
        failed: 1,
        ended: false,
        languages: ['fr'],
      },
    },
  };

  it('keeps what a removed job is priced on, without its words, by every removal', async () => {
    const over = { planState: counted as never, stopReason: 'PROVIDERS_UNAVAILABLE' };
    const deleted = await reported(over);
    const erased = await reported({ ...over, pricePolicyVersion: NEWER });
    const expired = await reported({ ...over, settledAt: NOW });
    const facts = lineFactsOf(await read(deleted.id), []);

    await repo.softDelete(deleted.id, deleted.userId, NOW);
    await new AccountDeletionRepository(prisma as never).deleteAllForUser(erased.userId);
    await repo.emptyExpired(NOW, NOW, 10);

    for (const { id } of [deleted, erased, expired]) {
      const row = await read(id);
      expect(lineFactsOf(row, [])).toEqual(facts);
      expect(JSON.stringify(row.planState)).not.toContain('private');
    }
  });

  it('does not let a late report write its text back on a deleted job', async () => {
    const job = await reported({
      status: ResearchJobStatus.COMPLETED_PARTIAL,
      reportMarkdown: null,
    });
    const evidence = new ResearchJobEvidenceRepository(prisma as never);
    await repo.softDelete(job.id, job.userId, NOW);
    const result = await evidence.saveReport({
      id: job.id,
      markdown: 'a private late report',
      provider: null,
      model: null,
      wordCount: 4,
      partial: false,
      now: NOW,
    });
    expect(result).toBe(DeepReportSaveResult.WRONG_STATE);
    expect((await read(job.id)).reportMarkdown).toBeNull();
  });

  it('keeps no text whichever comes first when a late report races the delete', async () => {
    const evidence = new ResearchJobEvidenceRepository(prisma as never);
    for (let round = 0; round < 20; round += 1) {
      const job = await reported({
        status: ResearchJobStatus.COMPLETED_PARTIAL,
        reportMarkdown: null,
      });
      const [result] = await Promise.all([
        evidence.saveReport({
          id: job.id,
          markdown: 'a private late report',
          provider: null,
          model: null,
          wordCount: 4,
          partial: false,
          now: NOW,
        }),
        repo.softDelete(job.id, job.userId, NOW),
      ]);
      const row = await read(job.id);
      expect(row.deletedAt).not.toBeNull();
      expect(row.reportMarkdown).toBe(
        result === DeepReportSaveResult.LATE ? DEEP_DELETED_REPORT_MARK : null,
      );
    }
  });

  it('does not count a charged job as a refund after its owner deletes it', async () => {
    const job = await reported({ settledAt: NOW });
    const dashboard = new ResearchJobDashboardRepository(prisma as never);
    await expect(dashboard.refunds(minutes(-600))).resolves.toMatchObject({ jobs: 0 });
    await repo.softDelete(job.id, job.userId, NOW);
    await expect(dashboard.refunds(minutes(-600))).resolves.toMatchObject({ jobs: 0 });
  });

  it('retention empties a settled job, keeps its money rows, and runs again without a change', async () => {
    const old = await reported({ settledAt: NOW });
    const owed = await reported();
    const edge = await reported({ settledAt: NOW, finishedAt: NOW });
    await charge(old.id);

    await expect(repo.emptyExpired(NOW, NOW, 10)).resolves.toBe(1);
    const first = await bytesOf(prisma, old.id);
    await expect(repo.emptyExpired(NOW, minutes(5), 10)).resolves.toBe(0);

    await expect(bytesOf(prisma, old.id)).resolves.toEqual(first);
    expect(JSON.stringify(first)).not.toContain('private');
    expect(await read(old.id)).toMatchObject({
      deletedAt: NOW,
      removal: ResearchJobRemoval.RETENTION,
      settledAt: NOW,
      costMicroUsd: 1234n,
      priceMicroUsd: 5000n,
      requestKey: old.requestKey,
      reportMarkdown: DEEP_DELETED_REPORT_MARK,
    });
    await expect(countCharges(prisma, old.id)).resolves.toBe(1);
    await expect(repo.findOwned(old.id, old.userId)).resolves.toBeNull();
    for (const { id } of [owed, edge]) {
      expect(await read(id)).toMatchObject({ deletedAt: null, reportMarkdown: 'a private report' });
    }
    await expect(countSources()).resolves.toBe(2);
  });

  it('the database refuses to delete a job from under its charges, as an older image would', async () => {
    const job = await reported({ settledAt: NOW });
    await charge(job.id);
    await expect(
      prisma.orm.public.ResearchJob.where((row) => row.finishedAt.lt(NOW))
        .where((row) => row.settledAt.isNotNull())
        .deleteAndCount(),
    ).rejects.toThrow();
    await expect(countCharges(prisma, job.id)).resolves.toBe(1);
  });

  it('an account deletion still removes its jobs with their charges', async () => {
    const job = await reported({ settledAt: NOW });
    await charge(job.id);
    await repo.emptyExpired(NOW, NOW, 10);

    const counts = await new AccountDeletionRepository(prisma as never).deleteAllForUser(
      job.userId,
    );

    expect(counts).toMatchObject({ jobs: 1, jobCharges: 1, jobsKeptForSettlement: 0 });
    await expect(countJobs(prisma)).resolves.toBe(0);
  });

  it('the row kept for a deleted account goes once it is settled, and only then', async () => {
    const kept = await reported({ pricePolicyVersion: NEWER });
    await charge(kept.id);
    const other = await reported({ settledAt: NOW });
    await new AccountDeletionRepository(prisma as never).deleteAllForUser(kept.userId);
    expect(await read(kept.id)).toMatchObject({ removal: ResearchJobRemoval.ACCOUNT });
    await expect(repo.deleteSettledOfGoneAccounts(10)).resolves.toBe(0);

    await repo.markSettled(kept.id, NOW);
    await expect(repo.deleteSettledOfGoneAccounts(10)).resolves.toBe(1);

    const left = await prisma.orm.public.ResearchJob.select('id').all();
    expect(left).toEqual([{ id: other.id }]);
    await expect(countCharges(prisma)).resolves.toBe(0);
  });
});
