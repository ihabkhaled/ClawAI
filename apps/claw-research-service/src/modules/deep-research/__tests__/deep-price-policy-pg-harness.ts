import { randomUUID } from 'node:crypto';

import { requireRow } from '@claw/shared-utilities';
import { all } from '@prisma/orm-postgres/orm-client';

import {
  type ResearchJob,
  ResearchJobBilling,
  type ResearchJobCreateInput,
  ResearchJobStatus,
} from '../../../generated/prisma';
import { createPrismaDatabase, type PrismaDatabase } from '../../../generated/prisma/client';

/** A price rule this release does not run. */
export const NEWER = 2;
export const NOW = new Date('2026-12-30T12:00:00.000Z');
export const minutes = (count: number): Date => new Date(NOW.getTime() + count * 60_000);

export const connect = (url: string): PrismaDatabase => createPrismaDatabase(url);

/** Every table a price rule guard could touch, emptied: each test then owns the queue. THROWAWAY database only. */
export const emptyJobs = async (prisma: PrismaDatabase): Promise<void> => {
  await prisma.orm.public.ResearchJob.where(all()).deleteAndCount();
  await prisma.orm.public.ResearchRun.where(all()).deleteAndCount();
};

export const jobById = async (prisma: PrismaDatabase, id: string): Promise<ResearchJob> =>
  requireRow(await prisma.orm.public.ResearchJob.where({ id }).first(), 'ResearchJob');

export const countJobs = async (prisma: PrismaDatabase, userId?: string): Promise<number> => {
  const jobs = prisma.orm.public.ResearchJob;
  const scoped = userId === undefined ? jobs : jobs.where({ userId });
  return (await scoped.aggregate((agg) => ({ total: agg.count() }))).total;
};

export const countCharges = async (prisma: PrismaDatabase, jobId?: string): Promise<number> => {
  const charges = prisma.orm.public.ResearchJobCharge;
  const scoped = jobId === undefined ? charges : charges.where({ jobId });
  return (await scoped.aggregate((agg) => ({ total: agg.count() }))).total;
};

/** The whole row and its sources as PostgreSQL holds them, so "untouched" is a byte comparison. */
export const bytesOf = async (prisma: PrismaDatabase, id: string): Promise<unknown> => {
  const rows = await prisma.query(
    prisma.raw.sql`
      SELECT to_jsonb(j) AS job,
        (SELECT jsonb_agg(to_jsonb(s) ORDER BY s."id") FROM "research_job_sources" s WHERE s."jobId" = j."id") AS sources
      FROM "research_jobs" j WHERE j."id" = ${id}`
      .returnsRow({ job: 'pg/jsonb@1', sources: 'pg/jsonb@1' })
      .build(),
  );
  return rows;
};

export const addJob = async (
  prisma: PrismaDatabase,
  over: Partial<ResearchJobCreateInput> = {},
): Promise<ResearchJob> => {
  const userId = over.userId ?? `pg-${randomUUID()}`;
  const run = await prisma.orm.public.ResearchRun.create({
    userId,
    workflow: 'SEARCH_THEN_FETCH',
    intent: 'a private topic',
    status: 'RUNNING',
  });
  const job = await prisma.orm.public.ResearchJob.create({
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
    ...over,
  });
  await prisma.orm.public.ResearchJobSource.create({
    jobId: job.id,
    url: 'https://a.example/',
    canonicalKey: 'a.example/',
    host: 'a.example',
    snippet: 'a private snippet',
    query: 'a private query',
  });
  return job;
};
