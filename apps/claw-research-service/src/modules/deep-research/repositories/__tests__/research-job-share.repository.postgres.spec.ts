import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { seedJob } from '../../__tests__/support/spec-job.factory';
import { ResearchJobShareRepository } from '../research-job-share.repository';

describe.skipIf(!specDatabaseUrl)('ResearchJobShareRepository on PostgreSQL', () => {
  let database: ReturnType<typeof connectSpecDatabase>;
  let repo: ResearchJobShareRepository;
  const now = new Date('2026-12-01T00:00:00.000Z');

  beforeAll(() => {
    database = connectSpecDatabase();
    repo = new ResearchJobShareRepository(database.prisma);
  });
  afterAll(async () => database.close());

  const shared = async (over = {}) => {
    const job = await seedJob(database.prisma, over);
    const token = randomUUID();
    await repo.replace(job.id, token, null, now);
    return { job, token };
  };

  it('keeps one link per job and reads it with the facts of the job', async () => {
    const { job, token } = await shared({ reportMarkdown: '# r', reportRevision: 2, pagesRead: 3 });

    expect(await repo.findReadable(token)).toMatchObject({
      jobId: job.id,
      job: { userId: job.userId, reportMarkdown: '# r', reportRevision: 2, pagesRead: 3 },
    });
    const next = randomUUID();
    await repo.replace(job.id, next, now, now);
    expect(await repo.findReadable(token)).toBeNull();
    expect((await repo.findByJob(job.id))?.tokenHash).toBe(next);
    expect(await repo.findJobIdByTokenHash(next)).toBe(job.id);
    expect(await repo.findJobIdByTokenHash(token)).toBeNull();
    await repo.deleteByJob(job.id);
    expect(await repo.findByJob(job.id)).toBeNull();
  });

  it('never reads a link of a removed job', async () => {
    const deleted = await shared({ deletedAt: now });
    const removed = await shared({ removal: 'ACCOUNT' });

    expect(await repo.findReadable(deleted.token)).toBeNull();
    expect(await repo.findReadable(removed.token)).toBeNull();
  });

  it('takes a link down for good, and only for a job that exists', async () => {
    const { job, token } = await shared();

    expect(await repo.isBlocked(job.id)).toBe(false);
    expect(await repo.takeDown(job.id, 'admin')).toEqual({ removed: true, blocked: true });
    expect(await repo.takeDown(job.id, 'admin')).toEqual({ removed: false, blocked: true });
    expect(await repo.isBlocked(job.id)).toBe(true);
    await repo.replace(job.id, token, null, now);
    expect(await repo.findReadable(token)).toBeNull();
    expect(await repo.takeDown(randomUUID(), 'admin')).toEqual({ removed: false, blocked: false });
  });

  it('removes every link of one person only', async () => {
    const userId = randomUUID();
    await shared({ userId });
    await shared({ userId });
    const other = await shared();

    expect(await repo.deleteByUser(userId)).toBe(2);
    expect(await repo.findByJob(other.job.id)).not.toBeNull();
  });

  it('reads one revision and the pages really read, cited ones first', async () => {
    const { job } = await shared();
    await database.prisma.orm.public.ResearchReportRevision.create({
      jobId: job.id,
      revision: 1,
      markdown: 'v1',
    });
    const source = (
      name: string,
      score: number,
      fetched: boolean,
      citationIndex: number | null,
    ) => ({
      jobId: job.id,
      url: name,
      canonicalKey: name,
      host: 'h',
      snippet: 's',
      query: 'q',
      score,
      fetched,
      citationIndex,
    });
    await database.prisma.orm.public.ResearchJobSource.createAndCount([
      source('low', 1, true, null),
      source('high', 9, true, null),
      source('cited', 0, true, 1),
      source('unread', 10, false, null),
    ]);

    expect(await repo.readRevision(job.id, 1)).toBe('v1');
    expect(await repo.readRevision(job.id, 2)).toBeNull();
    expect((await repo.readSources(job.id, 10)).map((row) => row.url)).toEqual([
      'cited',
      'high',
      'low',
    ]);
  });
});
