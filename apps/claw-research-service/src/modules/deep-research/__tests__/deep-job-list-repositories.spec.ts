import { describe, expect, it, vi } from 'vitest';

import { listDeepJobsSchema } from '../dto/deep-job-list.dto';
import { ResearchJobListRepository } from '../repositories/research-job-list.repository';
import { ResearchJobSourceViewRepository } from '../repositories/research-job-source-view.repository';
import { jobListConditions, jobListCountSql, jobListPageSql } from './deep-sql-render';
import { makeJob } from './deep-research-harness';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const parse = (input: Record<string, unknown>) => listDeepJobsSchema.parse(input);

describe('the list conditions, one filter at a time', () => {
  it('starts with the owner and removed jobs, and nothing else for an empty query', () => {
    const sql = jobListConditions('owner-1', parse({}));
    expect(sql.sql).toBe(
      '"userId" = ? AND "deletedAt" IS NULL AND ("reportExpiresAt" IS NULL OR "reportExpiresAt" > (now() AT TIME ZONE \'UTC\'))',
    );
    expect(sql.values).toEqual(['owner-1']);
  });

  it('passes each filter as a bound value, never inside the SQL text', () => {
    const query = parse({
      q: "100% sure_ 'quoted'",
      status: 'COMPLETED',
      origin: 'PAGE',
      billing: 'INCLUDED',
      language: 'AR',
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-02T00:00:00.000Z',
      hasReport: 'true',
    });
    const sql = jobListConditions('owner-1', query);
    expect(sql.sql).not.toContain('100%');
    expect(sql.sql).not.toContain('quoted');
    expect(sql.sql).toContain('"status" = ?::"ResearchJobStatus"');
    expect(sql.sql).toContain('"origin" = ?::"ResearchJobOrigin"');
    expect(sql.sql).toContain('"billing" = ?::"ResearchJobBilling"');
    expect(sql.sql).toContain('"createdAt" >= ?');
    expect(sql.sql).toContain('"createdAt" <= ?');
    expect(sql.values).toEqual(
      expect.arrayContaining([
        'owner-1',
        "100% sure_ 'quoted'",
        "%100\\% sure\\_ 'quoted'%",
        'COMPLETED',
        'PAGE',
        'INCLUDED',
        'ar',
        new Date('2026-12-01T00:00:00.000Z'),
        new Date('2026-12-02T00:00:00.000Z'),
      ]),
    );
  });

  it('asks for jobs with and without a report', () => {
    const withReport = jobListConditions('u', parse({ hasReport: 'true' }));
    const without = jobListConditions('u', parse({ hasReport: 'false' }));
    expect(withReport.sql).not.toContain('NOT COALESCE');
    expect(without.sql).toContain('NOT COALESCE');
  });

  it('keeps the owner in the page and the count for every filter', () => {
    for (const filter of [{}, { q: 'a b' }, { status: 'FAILED' }, { hasReport: 'false' }]) {
      for (const sql of [
        jobListPageSql('me', parse(filter)),
        jobListCountSql('me', parse(filter)),
      ]) {
        expect(sql.sql).toContain('"userId" = ?');
        expect(sql.values[0]).toBe('me');
      }
    }
  });
});

describe('ordering and paging', () => {
  it.each([
    ['createdAt', '"createdAt"'],
    ['status', '"status"'],
    ['title', 'lower(coalesce("title", "topic"))'],
    ['duration', '"activeMs"'],
    ['sources', '"pagesRead"'],
    ['billing', '"billing"'],
    ['origin', '"origin"'],
  ])('sorts by %s with a fixed column', (sort, column) => {
    const asc = jobListPageSql('u', parse({ sort, order: 'asc' }));
    expect(asc.sql).toContain(`${column} ASC`);
    expect(jobListPageSql('u', parse({ sort })).sql).toContain(`${column} DESC`);
  });

  it('orders by relevance with search text and by newest without', () => {
    expect(jobListPageSql('u', parse({ q: 'solar' })).sql).toContain('ts_rank');
    expect(jobListPageSql('u', parse({ sort: 'relevance' })).sql).toContain(
      'ORDER BY "createdAt" DESC, "id" DESC',
    );
    expect(jobListPageSql('u', parse({})).sql).toContain('ORDER BY "createdAt" DESC, "id" DESC');
  });

  it.each([10, 25, 50, 100])('limits a page to %i rows and skips the earlier pages', (limit) => {
    const sql = jobListPageSql('u', parse({ limit: String(limit), page: '3' }));
    expect(sql.values.slice(-2)).toEqual([limit, limit * 2]);
  });
});

describe('the query schema', () => {
  it('reads dates, flags and empty text', () => {
    const query = parse({ from: '2026-12-01', hasReport: 'false', q: '   ', language: '' });
    expect(query.from).toEqual(new Date('2026-12-01'));
    expect(query.hasReport).toBe(false);
    expect(query.q).toBeUndefined();
    expect(query.language).toBeUndefined();
  });

  it('refuses a bad date, a bad flag and a size outside 10, 25, 50, 100', () => {
    expect(() => parse({ to: 'tomorrow-ish' })).toThrow();
    expect(() => parse({ hasReport: 'maybe' })).toThrow();
    expect(() => parse({ limit: '20' })).toThrow();
  });
});

describe('ResearchJobListRepository', () => {
  const build = (found: { id: string; total: bigint }[], rows: ReturnType<typeof makeJob>[]) => {
    const prisma = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce(found)
        .mockResolvedValue([{ total: 42n }]),
      researchJob: { findMany: vi.fn().mockResolvedValue(rows) },
    };
    return { prisma, repository: new ResearchJobListRepository(prismaDouble(prisma)) };
  };

  it('returns the rows in the order of the ids and the window total', async () => {
    const a = makeJob({ id: 'a', userId: 'u' });
    const b = makeJob({ id: 'b', userId: 'u' });
    const { prisma, repository } = build(
      [
        { id: 'b', total: 7n },
        { id: 'a', total: 7n },
      ],
      [a, b],
    );
    const page = await repository.listPage('u', parse({}));
    expect(page.rows.map((row) => row.id)).toEqual(['b', 'a']);
    expect(page.total).toBe(7);
    expect(prisma.researchJob.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['b', 'a'] }, userId: 'u', deletedAt: null },
    });
  });

  it('drops an id whose row vanished between the two reads', async () => {
    const { repository } = build([{ id: 'gone', total: 1n }], []);
    expect((await repository.listPage('u', parse({}))).rows).toEqual([]);
  });

  it('reports zero for an empty first page without a second query', async () => {
    const { prisma, repository } = build([], []);
    expect(await repository.listPage('u', parse({}))).toEqual({ rows: [], total: 0 });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prisma.researchJob.findMany).not.toHaveBeenCalled();
  });

  it('reports the real total for a page past the end', async () => {
    const { prisma, repository } = build([], []);
    expect(await repository.listPage('u', parse({ page: '9' }))).toEqual({ rows: [], total: 42 });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('counts zero when the count query answers nothing', async () => {
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([]),
      researchJob: { findMany: vi.fn() },
    };
    const repository = new ResearchJobListRepository(prismaDouble(prisma));
    expect((await repository.listPage('u', parse({ page: '2' }))).total).toBe(0);
  });
});

describe('ResearchJobSourceViewRepository', () => {
  it("reads one job's sources, cited first, within the cap", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repository = new ResearchJobSourceViewRepository(
      prismaDouble({ researchJobSource: { findMany } }),
    );
    await repository.forDetail('job-1');
    const args = findMany.mock.calls[0]?.[0] as {
      where: unknown;
      orderBy: unknown[];
      take: number;
    };
    expect(args.where).toEqual({ jobId: 'job-1' });
    expect(args.orderBy).toHaveLength(3);
    expect(args.take).toBeGreaterThan(0);
  });
});
