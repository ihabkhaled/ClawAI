import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ResearchTranslationStatus } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { seedJob } from '../../../deep-research/__tests__/support/spec-job.factory';
import { ReportTranslationClaim } from '../../enums/report-translation-claim.enum';
import { DeepReportRepository } from '../deep-report.repository';

describe.skipIf(!specDatabaseUrl)('DeepReportRepository on PostgreSQL', () => {
  let database: ReturnType<typeof connectSpecDatabase>;
  let repo: DeepReportRepository;
  // The day's money is summed over everyone: each test takes a day of its own, later than the one before.
  let day = 0;

  beforeAll(() => {
    database = connectSpecDatabase();
    repo = new DeepReportRepository(database.prisma);
  });
  afterAll(async () => database.close());

  const claim = (job: { id: string; userId: string }, now: Date, over = {}) => ({
    jobId: job.id,
    userId: job.userId,
    requesterId: job.userId,
    revision: 0,
    locale: 'ar',
    heldMicroUsd: 100,
    model: 'm',
    dailyCapMicroUsd: 1000,
    perUserPerDay: 5,
    staleBefore: new Date(Date.now() - 60_000),
    now,
    ...over,
  });
  const nextDay = (): Date => new Date(Date.UTC(2200, 0, (day += 1), 12));
  const spendOf = (id: string) =>
    database.prisma.orm.public.ResearchTranslationSpend.where({ id }).first();

  it('saves one version per base revision, for the owner only', async () => {
    const job = await seedJob(database.prisma);
    const save = (userId: string, baseRevision: number, markdown: string) =>
      repo.saveRevision({ jobId: job.id, userId, baseRevision, markdown });

    expect(await save(randomUUID(), 0, 'thief')).toBe(false);
    expect(await save(job.userId, 0, 'one')).toBe(true);
    expect(await save(job.userId, 0, 'late')).toBe(false);
    expect(await save(job.userId, 1, 'two')).toBe(true);
    expect((await repo.listRevisions(job.id)).map((row) => row.revision)).toEqual([1, 2]);
    expect(await repo.findRevision(job.id, 2)).toEqual({ markdown: 'two' });
    expect(await repo.findRevision(job.id, 3)).toBeNull();
  });

  it('claims a translation once, keeps it alive and saves the result with its real cost', async () => {
    const job = await seedJob(database.prisma);
    const now = nextDay();
    const first = await repo.claimTranslation(claim(job, now));
    const { translationId = '', spendId = '' } = first;

    expect(first.claim).toBe(ReportTranslationClaim.CLAIMED);
    expect((await spendOf(spendId))?.heldMicroUsd).toBe(100n);
    expect((await repo.claimTranslation(claim(job, now))).claim).toBe(
      ReportTranslationClaim.PENDING,
    );
    expect(await repo.stillClaimed(translationId, spendId)).toBe(true);
    expect(await repo.stillClaimed(translationId, randomUUID())).toBe(false);

    await repo.finishTranslation({
      translationId,
      spendId,
      markdown: 'done',
      costMicroUsd: 40,
      now,
    });

    expect(await repo.findTranslation(job.id, 0, 'ar')).toEqual({
      status: ResearchTranslationStatus.READY,
      markdown: 'done',
    });
    expect(await spendOf(spendId)).toMatchObject({ heldMicroUsd: 0n, costMicroUsd: 40n });
    expect((await repo.claimTranslation(claim(job, now))).claim).toBe(ReportTranslationClaim.READY);
    expect(await repo.stillClaimed(translationId, spendId)).toBe(false);
  });

  it('lets a failed or abandoned attempt be claimed again under a new spend', async () => {
    const job = await seedJob(database.prisma);
    const now = nextDay();
    const { translationId = '', spendId = '' } = await repo.claimTranslation(claim(job, now));
    await repo.finishTranslation({ translationId, spendId, markdown: null, costMicroUsd: 1, now });
    expect((await repo.findTranslation(job.id, 0, 'ar'))?.status).toBe(
      ResearchTranslationStatus.FAILED,
    );

    const again = await repo.claimTranslation(claim(job, now));
    const taken = await repo.claimTranslation(
      claim(job, now, { staleBefore: new Date(Date.now() + 60_000) }),
    );

    expect(again.claim).toBe(ReportTranslationClaim.CLAIMED);
    expect(taken).toMatchObject({ claim: ReportTranslationClaim.CLAIMED, translationId });
    expect(taken.spendId).not.toBe(again.spendId);
  });

  it('refuses a removed or foreign job and both daily limits', async () => {
    const job = await seedJob(database.prisma);
    const now = nextDay();
    const claimOf = async (over: object): Promise<ReportTranslationClaim> =>
      (await repo.claimTranslation(claim(job, now, over))).claim;

    expect(await claimOf({ userId: randomUUID() })).toBe(ReportTranslationClaim.GONE);
    expect(await claimOf({ locale: 'fr' })).toBe(ReportTranslationClaim.CLAIMED);
    expect(await claimOf({ locale: 'de', perUserPerDay: 1 })).toBe(
      ReportTranslationClaim.USER_LIMIT,
    );
    expect(await claimOf({ locale: 'de', dailyCapMicroUsd: 150 })).toBe(
      ReportTranslationClaim.DAILY_LIMIT,
    );
    expect(await repo.findTranslation(job.id, 0, 'de')).toBeNull();
  });
});
