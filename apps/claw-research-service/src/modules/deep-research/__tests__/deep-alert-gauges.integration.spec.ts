import { all } from '@prisma/orm-postgres/orm-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ResearchChargeStatus, ResearchJobStatus } from '../../../generated/prisma';
import { createPrismaDatabase, type PrismaDatabase } from '../../../generated/prisma/client';
import { ResearchJobGaugesRepository } from '../repositories/research-job-gauges.repository';
import type { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

/**
 * The per-job alert counts against a REAL PostgreSQL with the research migrations applied and made-up rows. Skipped
 * unless `DEEP_ALERTS_TEST_DATABASE_URL` points at a database whose URL says `throwaway`: the suite empties it.
 */
const URL = process.env['DEEP_ALERTS_TEST_DATABASE_URL'];
const NOW = new Date();
const ago = (minutes: number): Date => new Date(NOW.getTime() - minutes * 60_000);
const ahead = (minutes: number): Date => ago(-minutes);

describe.skipIf(URL === undefined)('Deep research alert counts against PostgreSQL', () => {
  let prisma: PrismaDatabase;
  let repo: ResearchJobGaugesRepository;
  let n = 0;

  const job = async (data: Record<string, unknown>): Promise<string> => {
    n += 1;
    const created = await prisma.orm.public.ResearchJob.create({
      userId: 'made-up',
      runId: `da-run-${String(n)}`,
      topic: 'made up',
      maxQueries: 10,
      maxPages: 10,
      maxMinutes: 10,
      planState: {},
      expiresAt: ahead(600),
      ...data,
    });
    return created.id;
  };
  const wipe = async (): Promise<void> => {
    await prisma.orm.public.ResearchJobCharge.where(all()).deleteAndCount();
    await prisma.orm.public.ResearchJob.where(all()).deleteAndCount();
  };
  const done = { status: ResearchJobStatus.COMPLETED, finishedAt: ago(30), requestKey: null };

  beforeAll(() => {
    if (!(URL ?? '').includes('throwaway')) {
      throw new Error('DEEP_ALERTS_TEST_DATABASE_URL must be a throwaway database');
    }
    prisma = createPrismaDatabase(URL ?? '');
    repo = new ResearchJobGaugesRepository(prisma as unknown as PrismaService);
  });

  afterAll(async () => {
    await wipe();
    await prisma.close();
  });

  it('counts a silent worker, an expired job and an overdue answer, never a healthy or ended one', async () => {
    await wipe();
    await job({ status: ResearchJobStatus.RUNNING, updatedAt: ago(90) });
    await job({ status: ResearchJobStatus.QUEUED, expiresAt: ago(90) });
    await job({ status: ResearchJobStatus.PAUSED_BUDGET, decisionDeadlineAt: ago(90) });
    await job({ status: ResearchJobStatus.RUNNING, updatedAt: ago(5) });
    await job({ status: ResearchJobStatus.QUEUED, updatedAt: ago(90) });
    await job({
      status: ResearchJobStatus.PAUSED_BUDGET,
      decisionDeadlineAt: ahead(90),
      updatedAt: ago(90),
    });
    await job({ ...done, expiresAt: ago(90), updatedAt: ago(90) });

    expect(await repo.stuckJobs(ago(60))).toBe(3);
  });

  it('counts a cost past the limit and tolerance, and a call billed above its hold', async () => {
    await wipe();
    await job({ ...done, maxCostMicroUsd: 1000n, costMicroUsd: 1101n });
    await job({ ...done, maxCostMicroUsd: 1000n, costMicroUsd: 1100n });
    await job({ ...done, maxCostMicroUsd: null, costMicroUsd: 9_999_999n });
    await job({ ...done, finishedAt: ago(3000), maxCostMicroUsd: 1000n, costMicroUsd: 5000n });
    const billed = await job({ ...done, maxCostMicroUsd: 1000n, costMicroUsd: 10n });
    await prisma.orm.public.ResearchJobCharge.create({
      jobId: billed,
      operationId: 'op-1',
      status: ResearchChargeStatus.SETTLED,
      maxMicroUsd: 10n,
      costMicroUsd: 11n,
    });

    expect(await repo.overspentJobs(ago(1440), 10)).toBe(2);
  });

  it('counts a delivered job under the success line, not one at it or with nothing tried', async () => {
    await wipe();
    await job({ ...done, searchesAnswered: 2, failedQueries: 8 });
    await job({ ...done, pagesAttempted: 10, pagesRead: 2 });
    await job({ ...done, searchesAnswered: 3, failedQueries: 7, pagesAttempted: 10, pagesRead: 3 });
    await job({ ...done });
    await job({ ...done, finishedAt: ago(3000), searchesAnswered: 0, failedQueries: 5 });

    expect(await repo.underSuccessLine(ago(1440), 30)).toBe(2);
  });

  it('counts refunds that are our fault: failed or nothing delivered, not a cancel or an exempt job', async () => {
    await wipe();
    const owed = { finishedAt: ago(30) };
    await job({ ...owed, status: ResearchJobStatus.FAILED, requestKey: 'da-k1', billing: 'PAID' });
    await job({
      ...owed,
      status: ResearchJobStatus.COMPLETED,
      requestKey: 'da-k2',
      reportMarkdown: null,
    });
    await job({
      ...owed,
      status: ResearchJobStatus.COMPLETED,
      requestKey: 'da-k3',
      reportMarkdown: 'r',
    });
    await job({ ...owed, status: ResearchJobStatus.CANCELLED, requestKey: 'da-k4' });
    await job({
      ...owed,
      status: ResearchJobStatus.FAILED,
      requestKey: 'da-k5',
      billing: 'EXEMPT',
    });
    await job({ finishedAt: ago(3000), status: ResearchJobStatus.FAILED, requestKey: 'da-k6' });

    expect(await repo.platformFaultRefunds(ago(1440))).toBe(2);
  });
});
