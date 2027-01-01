import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ResearchJobStatus } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { seedJob } from '../../__tests__/support/spec-job.factory';
import { ResearchJobGaugesRepository } from '../research-job-gauges.repository';

// Every gauge reads the whole table: each test uses years no other spec writes.
describe.skipIf(!specDatabaseUrl)('ResearchJobGaugesRepository on PostgreSQL', () => {
  let database: ReturnType<typeof connectSpecDatabase>;
  let repo: ResearchJobGaugesRepository;

  beforeAll(() => {
    database = connectSpecDatabase();
    repo = new ResearchJobGaugesRepository(database.prisma);
  });
  afterAll(async () => database.close());

  const at = (year: number): Date => new Date(Date.UTC(year, 0, 1));
  const end = (id: string) =>
    database.prisma.orm.public.ResearchJob.where({ id }).updateAndCount({
      status: ResearchJobStatus.COMPLETED,
    });

  it('tells the oldest due job and the oldest owed settlement', async () => {
    const due = await seedJob(database.prisma, {
      status: ResearchJobStatus.RUNNING,
      nextRunAt: at(1961),
    });
    await seedJob(database.prisma, { finishedAt: at(1962) });
    await seedJob(database.prisma, { finishedAt: at(1960), billing: 'EXEMPT' });

    expect(await repo.oldestDueSince(at(1965))).toEqual(at(1961));
    expect(await repo.oldestUnsettledSince()).toEqual(at(1962));
    await end(due.id);
  });

  it('counts jobs stuck past their lifetime, their deadline or their last write', async () => {
    const cutoff = at(1971);
    const before = await repo.stuckJobs(cutoff);
    const expired = await seedJob(database.prisma, {
      status: ResearchJobStatus.QUEUED,
      expiresAt: at(1970),
    });
    const unanswered = await seedJob(database.prisma, {
      status: ResearchJobStatus.PAUSED_BUDGET,
      decisionDeadlineAt: at(1970),
    });
    await seedJob(database.prisma, { status: ResearchJobStatus.PAUSED_OWNER });
    await seedJob(database.prisma, { expiresAt: at(1970) });

    expect((await repo.stuckJobs(cutoff)) - before).toBe(2);
    await end(expired.id);
    await end(unanswered.id);
  });

  it('counts overspent jobs, thin deliveries and refunds since a time', async () => {
    const since = at(2800);
    const finishedAt = at(2801);
    const overspentBefore = await repo.overspentJobs(since, 10);
    await seedJob(database.prisma, { finishedAt, maxCostMicroUsd: 100n, costMicroUsd: 111n });
    await seedJob(database.prisma, { finishedAt, maxCostMicroUsd: 100n, costMicroUsd: 110n });
    const billed = await seedJob(database.prisma, { finishedAt });
    await database.prisma.orm.public.ResearchJobCharge.create({
      jobId: billed.id,
      operationId: randomUUID(),
      maxMicroUsd: 1n,
      costMicroUsd: 2n,
    });
    await seedJob(database.prisma, { finishedAt, searchesAnswered: 1, failedQueries: 9 });
    await seedJob(database.prisma, { finishedAt, status: ResearchJobStatus.FAILED });

    expect((await repo.overspentJobs(since, 10)) - overspentBefore).toBe(2);
    expect(await repo.underSuccessLine(since, 50)).toBe(1);
    // The failed job, and the four finished ones that delivered no report.
    expect(await repo.platformFaultRefunds(since)).toBe(5);
    expect(await repo.platformFaultRefunds(at(2802))).toBe(0);
  });

  it('counts jobs of an unknown price rule, providers out of credit and the database size', async () => {
    const rules = await repo.unknownPriceRule();
    const providers = await repo.providersOutOfCredit();
    await seedJob(database.prisma, { pricePolicyVersion: 99 });
    const provider = await database.prisma.orm.public.SearchProvider.create({
      kind: 'EXA',
      name: `spec-${randomUUID()}`,
      baseUrl: 'u',
      enabled: false,
      creditExhaustedAt: at(2026),
    });

    expect((await repo.unknownPriceRule()) - rules).toBe(1);
    expect(await repo.providersOutOfCredit()).toBeGreaterThan(providers);
    expect(await repo.databaseSizeBytes()).toBeGreaterThan(1_000_000);
    await database.prisma.orm.public.SearchProvider.where({ id: provider.id }).deleteAndCount();
  });
});
