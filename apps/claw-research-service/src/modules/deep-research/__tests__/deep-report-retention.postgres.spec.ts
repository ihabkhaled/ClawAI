import { randomUUID } from 'node:crypto';

import { type ResearchJob, ResearchJobStatus } from '../../../generated/prisma';
import type { PrismaDatabase } from '../../../generated/prisma/client';
import { listDeepJobsSchema } from '../dto/deep-job-list.dto';
import { ResearchJobListRepository } from '../repositories/research-job-list.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { addJob, connect, emptyJobs, jobById } from './deep-price-policy-pg-harness';

/**
 * Keeping and deleting old reports: each report's own expiry date, enforced on every read at once and by the cleanup.
 * Real PostgreSQL, made-up rows, a THROWAWAY database only (every job in it is deleted).
 */
const URL = process.env['DEEP_RETENTION_PG_URL'];
const DAY = 24 * 60 * 60 * 1000;

describe.skipIf(URL === undefined)('how long a Deep research report is kept', () => {
  let prisma: PrismaDatabase;
  let repo: ResearchJobRepository;
  let lists: ResearchJobListRepository;
  const now = new Date();
  const daysFromNow = (days: number): Date => new Date(now.getTime() + days * DAY);

  const finished = (over: Parameters<typeof addJob>[1] = {}): Promise<ResearchJob> =>
    addJob(prisma, {
      status: ResearchJobStatus.COMPLETED,
      reportMarkdown: 'a private report',
      finishedAt: daysFromNow(-1),
      settledAt: daysFromNow(-1),
      ...over,
    });
  const read = (id: string): Promise<ResearchJob> => jobById(prisma, id);
  const keptDays = (job: ResearchJob): number | null =>
    job.reportExpiresAt === null || job.finishedAt === null
      ? null
      : (job.reportExpiresAt.getTime() - job.finishedAt.getTime()) / DAY;

  beforeAll(() => {
    prisma = connect(URL as string);
    repo = new ResearchJobRepository(prisma as never);
    lists = new ResearchJobListRepository(prisma as never);
  });
  beforeEach(() => emptyJobs(prisma));
  afterAll(() => prisma.close());

  it('stamps each finished job from its own days, and a job without any from the platform number', async () => {
    const legacy = await finished();
    const tenDays = await finished({ reportRetentionDays: 10 });
    const forever = await finished({ reportRetentionDays: 0 });
    const running = await addJob(prisma, { status: ResearchJobStatus.RUNNING });

    await expect(repo.stampReportExpiry(90, 50)).resolves.toBe(2);

    expect(keptDays(await read(legacy.id))).toBe(90);
    expect(keptDays(await read(tenDays.id))).toBe(10);
    expect((await read(forever.id)).reportExpiresAt).toBeNull();
    expect((await read(running.id)).reportExpiresAt).toBeNull();
  });

  it('lists a report close to its date once, and none that is far, expired, gone or of an unknown price rule', async () => {
    const near = await finished({ reportExpiresAt: daysFromNow(2) });
    await finished({ reportExpiresAt: daysFromNow(9) });
    await finished({ reportExpiresAt: daysFromNow(-1) });
    await finished({ reportExpiresAt: daysFromNow(2), reportMarkdown: null });
    await finished({ reportExpiresAt: daysFromNow(2), deletedAt: now });
    await finished({ reportExpiresAt: daysFromNow(2), pricePolicyVersion: 99 });
    const ids = async (): Promise<string[]> =>
      (await repo.listExpiring(now, daysFromNow(3), 50)).map((job) => job.id);

    await expect(ids()).resolves.toEqual([near.id]);
    await repo.markExpiryNotice(near.id, now);
    await expect(ids()).resolves.toEqual([]);
    expect((await read(near.id)).reportExpiresAt).toEqual(near.reportExpiresAt);
  });

  it('never moves a date once given, whatever the platform number becomes', async () => {
    const job = await finished();
    await repo.stampReportExpiry(90, 50);

    await expect(repo.stampReportExpiry(7, 50)).resolves.toBe(0);
    // A platform number lowered afterwards gives a later cutoff; the stored date still wins.
    await expect(repo.emptyExpired(now, now, 50)).resolves.toBe(0);
    expect(keptDays(await read(job.id))).toBe(90);
  });

  it('stamps in bounded steps', async () => {
    await finished();
    await finished();
    await finished();

    await expect(repo.stampReportExpiry(90, 2)).resolves.toBe(2);
    await expect(repo.stampReportExpiry(90, 2)).resolves.toBe(1);
  });

  it('empties a report on its date and not before, and never one kept without expiry', async () => {
    const job = await finished({ reportRetentionDays: 10, finishedAt: daysFromNow(-1) });
    const forever = await finished({ reportRetentionDays: 0, finishedAt: daysFromNow(-4000) });
    await repo.stampReportExpiry(90, 50);
    const expires = (await read(job.id)).reportExpiresAt as Date;
    const cutoff = daysFromNow(-90);

    await expect(repo.emptyExpired(cutoff, new Date(expires.getTime() - 1), 50)).resolves.toBe(0);
    await expect(repo.emptyExpired(cutoff, expires, 50)).resolves.toBe(1);
    await expect(repo.emptyExpired(cutoff, expires, 50)).resolves.toBe(0);

    expect((await read(job.id)).topic).toBe('');
    expect((await read(forever.id)).reportMarkdown).toBe('a private report');
  });

  it('leaves an expired job that is still owed a settlement whole', async () => {
    const owed = await finished({ reportExpiresAt: daysFromNow(-1), settledAt: null });

    await expect(repo.emptyExpired(daysFromNow(-90), now, 50)).resolves.toBe(0);
    expect((await read(owed.id)).reportMarkdown).toBe('a private report');
  });

  it('refuses an expired report on every read before any cleanup ran, and only the owner reads a kept one', async () => {
    const userId = `pg-${randomUUID()}`;
    const kept = await finished({ userId, reportExpiresAt: daysFromNow(1) });
    const forever = await finished({ userId, reportRetentionDays: 0 });
    const expired = await finished({ userId, reportExpiresAt: daysFromNow(-1) });

    await expect(repo.findOwned(expired.id, userId)).resolves.toBeNull();
    await expect(repo.findOwned(kept.id, 'somebody-else')).resolves.toBeNull();
    await expect(repo.findOwned(kept.id, userId)).resolves.toMatchObject({ id: kept.id });
    const listed = (await repo.listOwned(userId, 10)).map((job) => job.id).sort();
    expect(listed).toEqual([kept.id, forever.id].sort());
    const page = await lists.listPage(userId, listDeepJobsSchema.parse({}));
    expect(page.total).toBe(2);
    expect(page.rows.map((job) => job.id).sort()).toEqual([kept.id, forever.id].sort());
    await expect(repo.softDelete(expired.id, userId, now)).resolves.toBe(false);
  });

  it('says whether somebody still has a job of their own to open', async () => {
    const userId = `pg-${randomUUID()}`;
    await finished({ userId, reportExpiresAt: daysFromNow(-1) });
    await expect(repo.hasOwned(userId)).resolves.toBe(false);

    await finished({ userId, reportExpiresAt: daysFromNow(1) });
    await expect(repo.hasOwned(userId)).resolves.toBe(true);
    await expect(repo.hasOwned('somebody-else')).resolves.toBe(false);
  });
});
