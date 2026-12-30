import { randomUUID } from 'node:crypto';

import { PrismaPg } from '@prisma/adapter-pg';

import {
  Prisma,
  PrismaClient,
  type ResearchJob,
  ResearchJobBilling,
  ResearchJobStatus,
} from '../../../generated/prisma';

/** A price rule this release does not run. */
export const NEWER = 2;
export const NOW = new Date('2026-12-30T12:00:00.000Z');
export const minutes = (count: number): Date => new Date(NOW.getTime() + count * 60_000);

export const connect = (url: string): PrismaClient =>
  new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

/** Every table a price rule guard could touch, emptied: each test then owns the queue. THROWAWAY database only. */
export const emptyJobs = async (prisma: PrismaClient): Promise<void> => {
  await prisma.researchJob.deleteMany({});
  await prisma.researchRun.deleteMany({});
};

/** The whole row and its sources as PostgreSQL holds them, so "untouched" is a byte comparison. */
export const bytesOf = (prisma: PrismaClient, id: string): Promise<unknown> =>
  prisma.$queryRaw(Prisma.sql`
    SELECT to_jsonb(j) AS job,
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY s."id") FROM "research_job_sources" s WHERE s."jobId" = j."id") AS sources
    FROM "research_jobs" j WHERE j."id" = ${id}`);

export const addJob = async (
  prisma: PrismaClient,
  over: Partial<Prisma.ResearchJobUncheckedCreateInput> = {},
): Promise<ResearchJob> => {
  const userId = over.userId ?? `pg-${randomUUID()}`;
  const run = await prisma.researchRun.create({
    data: { userId, workflow: 'SEARCH_THEN_FETCH', intent: 'a private topic', status: 'RUNNING' },
  });
  return prisma.researchJob.create({
    data: {
      userId,
      runId: run.id,
      topic: 'a private topic',
      questions: ['a private question'],
      status: ResearchJobStatus.QUEUED,
      planSlug: 'pro',
      billing: ResearchJobBilling.PAID,
      requestKey: `page:${randomUUID()}`,
      maxQueries: 7,
      maxPages: 5,
      maxMinutes: 3,
      planState: {},
      nextRunAt: minutes(-30),
      expiresAt: minutes(60 * 24),
      createdAt: minutes(-60),
      sources: {
        create: {
          url: 'https://a.example/',
          canonicalKey: 'a.example/',
          host: 'a.example',
          snippet: 'a private snippet',
          query: 'a private query',
        },
      },
      ...over,
    },
  });
};
