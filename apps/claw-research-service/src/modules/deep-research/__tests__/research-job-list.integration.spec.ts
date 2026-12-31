import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  ResearchJobBilling,
  ResearchJobOrigin,
  ResearchJobStatus,
} from '../../../generated/prisma';
import { createPrismaDatabase, type PrismaDatabase } from '../../../generated/prisma/client';
import { listDeepJobsSchema } from '../dto/deep-job-list.dto';
import { ResearchJobListRepository } from '../repositories/research-job-list.repository';
import type { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

/**
 * The job list against a REAL PostgreSQL that has the research migrations applied (full text, trigrams, generated
 * column). Skipped unless `DEEP_JOBS_TEST_DATABASE_URL` points at a throwaway database holding made-up data:
 *   docker run -d -p 55433:5432 -e POSTGRES_PASSWORD=throwaway postgres:16
 *   RESEARCH_DATABASE_URL=... npx prisma migrate deploy
 */
const URL = process.env['DEEP_JOBS_TEST_DATABASE_URL'] ?? process.env['CLAW_SPEC_DATABASE_URL'];
const ME = 'it-owner';
const OTHER = 'it-other';

const topics = [
  'solar energy prices in 2025',
  'حالة الاقتصاد المصري هذا العام',
  '中国电动汽车市场分析报告',
  "O'Brien v. Smith ruling",
  '100% renewable grid study',
  'snake_case naming and back\\slash notes',
  'quantum computing basics',
];

describe.skipIf(URL === undefined)('ResearchJobListRepository against PostgreSQL', () => {
  let prisma: PrismaDatabase;
  let repo: ResearchJobListRepository;

  const ask = (query: Record<string, unknown>, userId = ME) =>
    repo.listPage(userId, listDeepJobsSchema.parse(query));
  const topicsOf = async (query: Record<string, unknown>, userId = ME): Promise<string[]> =>
    (await ask({ limit: '100', ...query }, userId)).rows.map((row) => row.topic);

  beforeAll(async () => {
    prisma = createPrismaDatabase(URL ?? '');
    repo = new ResearchJobListRepository(prisma as unknown as PrismaService);
    await prisma.orm.public.ResearchJob.where((job) => job.userId.in([ME, OTHER])).deleteAndCount();
    const base = {
      maxQueries: 10,
      maxPages: 10,
      maxMinutes: 10,
      planState: {},
      expiresAt: new Date(Date.now() + 86_400_000),
    };
    await prisma.orm.public.ResearchJob.createAndCount(
      topics.map((topic, index) => ({
        ...base,
        id: `it-${String(index)}`,
        runId: `it-run-${String(index)}`,
        userId: ME,
        topic,
        status: index === 0 ? ResearchJobStatus.RUNNING : ResearchJobStatus.COMPLETED,
        origin: index % 2 === 0 ? ResearchJobOrigin.PAGE : ResearchJobOrigin.CHAT,
        billing: index === 1 ? ResearchJobBilling.PAID : ResearchJobBilling.INCLUDED,
        language: index === 1 ? 'ar' : 'en',
        languages: index === 2 ? ['zh', 'en'] : [],
        reportMarkdown: index === 6 ? '# report' : null,
        createdAt: new Date(Date.UTC(2026, 0, 1 + index)),
      })),
    );
    // Each row apart: they set different columns.
    for (const data of [
      {
        ...base,
        id: 'it-gone',
        runId: 'it-run-gone',
        userId: ME,
        topic: 'deleted solar job',
        deletedAt: new Date(),
      },
      {
        ...base,
        id: 'it-theirs',
        runId: 'it-run-theirs',
        userId: OTHER,
        topic: 'solar energy of someone else',
      },
    ]) {
      await prisma.orm.public.ResearchJob.create(data);
    }
  });

  afterAll(async () => {
    await prisma.orm.public.ResearchJob.where((job) => job.userId.in([ME, OTHER])).deleteAndCount();
    await prisma.close();
  });

  it('lists only the owner, never a deleted job, newest first, with the real total', async () => {
    const page = await ask({});
    expect(page.total).toBe(topics.length);
    expect(page.rows.map((row) => row.id)).toEqual([
      'it-6',
      'it-5',
      'it-4',
      'it-3',
      'it-2',
      'it-1',
      'it-0',
    ]);
    expect((await ask({}, OTHER)).rows.map((row) => row.id)).toEqual(['it-theirs']);
  });

  it('never leaks another user through a search', async () => {
    expect(await topicsOf({ q: 'solar' })).toEqual(['solar energy prices in 2025']);
  });

  it('pages: a middle page, a page past the end keeps the true total', async () => {
    const second = await ask({ limit: '10', page: '1' });
    expect(second.rows).toHaveLength(7);
    const past = await ask({ limit: '10', page: '5' });
    expect(past.rows).toEqual([]);
    expect(past.total).toBe(7);
  });

  it.each([
    ['whole word', 'quantum', 'quantum computing basics'],
    ['part of a word', 'antum', 'quantum computing basics'],
    ['a typo', 'quantm', 'quantum computing basics'],
    ['Arabic', 'الاقتصاد', 'حالة الاقتصاد المصري هذا العام'],
    ['part of an Arabic word', 'قتصاد', 'حالة الاقتصاد المصري هذا العام'],
    ['Chinese', '电动汽车', '中国电动汽车市场分析报告'],
    ['part of a Chinese run', '汽车市场', '中国电动汽车市场分析报告'],
    ['a quote', "O'Brien", "O'Brien v. Smith ruling"],
    ['a percent sign as a plain character', '100%', '100% renewable grid study'],
    ['an underscore as a plain character', 'snake_case', 'snake_case naming and back\\slash notes'],
    ['a backslash as a plain character', 'back\\slash', 'snake_case naming and back\\slash notes'],
  ])('finds %s', async (_name, q, expected) => {
    expect(await topicsOf({ q })).toContain(expected);
  });

  it('a lone percent sign or underscore is not a wildcard', async () => {
    expect(await topicsOf({ q: '%' })).toEqual(['100% renewable grid study']);
    expect(await topicsOf({ q: '_' })).toEqual(['snake_case naming and back\\slash notes']);
  });

  it('search syntax is plain text, not an operator, and very long input is safe', async () => {
    await expect(
      topicsOf({ q: "quantum & | ! ( <-> ' ; DROP TABLE research_jobs; --" }),
    ).resolves.toBeDefined();
    await expect(topicsOf({ q: 'quantum '.repeat(25).trim() })).resolves.toContain(
      'quantum computing basics',
    );
    expect((await ask({})).total).toBe(topics.length);
  });

  it('filters by status, origin, billing, language, dates and report', async () => {
    expect((await ask({ status: 'RUNNING' })).total).toBe(1);
    expect((await ask({ origin: 'CHAT' })).total).toBe(3);
    expect((await ask({ billing: 'PAID' })).total).toBe(1);
    expect((await ask({ language: 'AR' })).total).toBe(1);
    expect((await ask({ language: 'zh' })).total).toBe(1);
    expect((await ask({ hasReport: 'true' })).total).toBe(1);
    expect((await ask({ hasReport: 'false' })).total).toBe(topics.length - 1);
    expect((await ask({ from: '2026-01-03T00:00:00Z', to: '2026-01-04T23:59:59Z' })).total).toBe(2);
  });

  it('sorts by an allowed column both ways', async () => {
    const up = await ask({ sort: 'createdAt', order: 'asc' });
    expect(up.rows[0]?.id).toBe('it-0');
    const byTitle = await ask({ sort: 'title', order: 'asc' });
    expect(byTitle.rows).toHaveLength(topics.length);
  });
});
