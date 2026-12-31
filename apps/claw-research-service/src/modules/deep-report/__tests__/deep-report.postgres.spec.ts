import { randomUUID } from 'node:crypto';

import { all } from '@prisma/orm-postgres/orm-client';
import { param } from '@prisma/orm-postgres/runtime';

import { ResearchJobStatus } from '../../../generated/prisma';
import type { PrismaDatabase } from '../../../generated/prisma/client';
import { ResearchJobRepository } from '../../deep-research/repositories/research-job.repository';
import {
  addJob,
  connect,
  emptyJobs,
  jobById,
  minutes,
  NOW,
} from '../../deep-research/__tests__/deep-price-policy-pg-harness';
import { ReportTranslationClaim } from '../enums/report-translation-claim.enum';
import { DeepReportRepository } from '../repositories/deep-report.repository';

/**
 * Edits and translations on real PostgreSQL: one edit wins, the day's money cannot be passed by two calls at once,
 * and removing a report takes its versions and translations with it. A THROWAWAY database only.
 */
const URL = process.env['DEEP_PRICE_POLICY_PG_URL'];

describe.skipIf(URL === undefined)('report versions and translations on PostgreSQL', () => {
  let prisma: PrismaDatabase;
  let reports: DeepReportRepository;

  const finished = () =>
    addJob(prisma, {
      status: ResearchJobStatus.COMPLETED,
      reportMarkdown: 'a private report',
      finishedAt: minutes(-5),
    });
  const claim = (
    job: { id: string; userId: string },
    over: Partial<Parameters<DeepReportRepository['claimTranslation']>[0]> = {},
  ) =>
    reports.claimTranslation({
      jobId: job.id,
      userId: job.userId,
      requesterId: job.userId,
      revision: 0,
      locale: 'de',
      heldMicroUsd: 600,
      model: 'cheap',
      dailyCapMicroUsd: 1000,
      perUserPerDay: 10,
      staleBefore: minutes(-30),
      now: NOW,
      ...over,
    });

  const rows = async (
    model: 'ResearchReportRevision' | 'ResearchReportTranslation' | 'ResearchTranslationSpend',
  ) => (await prisma.orm.public[model].aggregate((agg) => ({ total: agg.count() }))).total;

  beforeAll(() => {
    prisma = connect(URL as string);
    reports = new DeepReportRepository(prisma as never);
  });
  beforeEach(async () => {
    await prisma.orm.public.ResearchTranslationSpend.where(all()).deleteAndCount();
    await prisma.orm.public.ResearchJobCharge.where(all()).deleteAndCount();
    await emptyJobs(prisma);
  });
  afterAll(async () => {
    await prisma.close();
  });

  it('lets one of two edits of the same version win, and never changes the written report', async () => {
    const job = await finished();
    const save = (markdown: string) =>
      reports.saveRevision({ jobId: job.id, userId: job.userId, baseRevision: 0, markdown });
    const won = await Promise.all([save('one'), save('two')]);
    expect(won.filter(Boolean)).toHaveLength(1);
    expect(await reports.listRevisions(job.id)).toHaveLength(1);
    const row = await jobById(prisma, job.id);
    expect(row).toMatchObject({ reportRevision: 1, reportMarkdown: 'a private report' });
    await expect(
      reports.saveRevision({ jobId: job.id, userId: randomUUID(), baseRevision: 1, markdown: 'x' }),
    ).resolves.toBe(false);
  });

  it('never holds past the day limit, however many ask at once', async () => {
    const jobs = [await finished(), await finished(), await finished()];
    const answers = await Promise.all(jobs.map((job) => claim(job)));
    expect(answers.filter((a) => a.claim === ReportTranslationClaim.CLAIMED)).toHaveLength(1);
    expect(answers.filter((a) => a.claim === ReportTranslationClaim.DAILY_LIMIT)).toHaveLength(2);
  });

  it('claims one translation once, caches it and limits a user per day', async () => {
    const job = await finished();
    const [first, second] = await Promise.all([claim(job), claim(job)]);
    const claims = [first.claim, second.claim].sort();
    expect(claims).toEqual([ReportTranslationClaim.CLAIMED, ReportTranslationClaim.PENDING].sort());
    const won = first.claim === ReportTranslationClaim.CLAIMED ? first : second;
    await reports.finishTranslation({
      translationId: won.translationId as string,
      spendId: won.spendId as string,
      markdown: 'ein Bericht',
      costMicroUsd: 40,
      now: NOW,
    });
    expect(await reports.findTranslation(job.id, 0, 'de')).toMatchObject({
      markdown: 'ein Bericht',
    });
    expect((await claim(job)).claim).toBe(ReportTranslationClaim.READY);
    expect((await claim(job, { locale: 'fr', perUserPerDay: 1 })).claim).toBe(
      ReportTranslationClaim.USER_LIMIT,
    );
  });

  it('counts a shared reader against their own day, and pays one translation once for all readers', async () => {
    const job = await finished();
    const readers = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const answers = await Promise.all(readers.map((requesterId) => claim(job, { requesterId })));
    expect(answers.filter((a) => a.claim === ReportTranslationClaim.CLAIMED)).toHaveLength(1);
    expect(answers.filter((a) => a.claim === ReportTranslationClaim.PENDING)).toHaveLength(3);
    expect(await rows('ResearchTranslationSpend')).toBe(1);
    const [reader = ''] = readers;
    const second = await finished();
    const over = { requesterId: reader, perUserPerDay: 1, dailyCapMicroUsd: 1_000_000 };
    await claim(second, { ...over, locale: 'fr' });
    const third = await claim(second, { ...over, locale: 'it' });
    expect(third.claim).toBe(ReportTranslationClaim.USER_LIMIT);
  });

  it('keeps a running translation alive, so it is not taken over and paid twice', async () => {
    const job = await finished();
    const won = await claim(job);
    await prisma.execute(
      prisma.raw
        .sql`UPDATE "research_report_translations" SET "updatedAt" = ${param(minutes(-60), { codecId: 'pg/timestamp-date@1' })}`
        .affectedCount()
        .build(),
    );
    await expect(
      reports.stillClaimed(won.translationId as string, won.spendId as string),
    ).resolves.toBe(true);
    expect((await claim(job)).claim).toBe(ReportTranslationClaim.PENDING);
  });

  it('wipes versions and translations with the report and keeps the money', async () => {
    const job = await finished();
    await reports.saveRevision({
      jobId: job.id,
      userId: job.userId,
      baseRevision: 0,
      markdown: 'private edit',
    });
    const won = await claim(job);
    await expect(
      new ResearchJobRepository(prisma as never).softDelete(job.id, job.userId, NOW),
    ).resolves.toBe(true);
    expect(await rows('ResearchReportRevision')).toBe(0);
    expect(await rows('ResearchReportTranslation')).toBe(0);
    expect(await rows('ResearchTranslationSpend')).toBe(1);
    await expect(
      reports.stillClaimed(won.translationId as string, won.spendId as string),
    ).resolves.toBe(false);
    expect((await claim(job)).claim).toBe(ReportTranslationClaim.GONE);
  });
});
