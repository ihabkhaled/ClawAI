import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { RuntimeCrawlProfile, RuntimeCrawlStatus } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { RuntimeCrawlConfigRepository } from '../runtime-crawl-config.repository';
import { RuntimeCrawlPageRepository } from '../runtime-crawl-page.repository';
import { RuntimeCrawlRunRepository } from '../runtime-crawl-run.repository';

describe.skipIf(!specDatabaseUrl)('runtime crawl repositories on PostgreSQL', () => {
  let database: ReturnType<typeof connectSpecDatabase>;
  let runs: RuntimeCrawlRunRepository;

  beforeAll(() => {
    database = connectSpecDatabase();
    runs = new RuntimeCrawlRunRepository(database.prisma);
  });
  afterAll(async () => database.close());

  const start = (userId: string, startedAt: Date, status = RuntimeCrawlStatus.RUNNING) =>
    runs.create({
      userId,
      profile: RuntimeCrawlProfile.CRAWL,
      startUrl: 'https://a.example/',
      maxPages: 10,
      maxDepth: 2,
      startedAt,
      status,
    });

  describe('RuntimeCrawlConfigRepository', () => {
    it('keeps one settings row and changes it', async () => {
      const repo = new RuntimeCrawlConfigRepository(database.prisma);
      if ((await repo.find()) === null) {
        await repo.create({ maxPagesPerRun: 7 });
      }

      await repo.update({ maxPagesPerRun: 9, retentionDays: null });

      expect(await repo.find()).toMatchObject({ maxPagesPerRun: 9, retentionDays: null });
    });
  });

  describe('RuntimeCrawlRunRepository', () => {
    it('counts the whole allowance of a live run and nothing for a dead one', async () => {
      const userId = randomUUID();
      const since = new Date('2026-05-01T00:00:00.000Z');
      const stale = new Date('2026-05-01T11:00:00.000Z');
      await start(userId, new Date('2026-05-01T12:00:00.000Z'));
      await start(userId, new Date('2026-05-01T10:00:00.000Z'));
      const done = await start(userId, new Date('2026-05-01T09:00:00.000Z'));
      await runs.update(done.id, { status: RuntimeCrawlStatus.COMPLETED, pagesFetched: 3 });
      await start(userId, new Date('2026-04-30T09:00:00.000Z'));

      expect(await runs.usageSince(userId, since, stale)).toEqual({
        running: 1,
        runsToday: 3,
        pagesToday: 13,
      });
    });

    it('reads a run for its owner only, newest first', async () => {
      const userId = randomUUID();
      const older = await start(userId, new Date('2026-01-01'));
      const newer = await start(userId, new Date('2026-02-01'));

      expect((await runs.findOwned(older.id, userId))?.id).toBe(older.id);
      expect(await runs.findOwned(older.id, randomUUID())).toBeNull();
      expect((await runs.listByUser(userId, 5)).map((run) => run.id)).toEqual([newer.id, older.id]);
      await expect(runs.update(randomUUID(), { pagesFetched: 1 })).rejects.toThrow(
        'RuntimeCrawlRun',
      );
    });

    it('fails only stale running runs, then purges only finished old ones', async () => {
      const userId = randomUUID();
      const dead = await start(userId, new Date('1971-01-01'));
      const alive = await start(userId, new Date('2026-01-01'));

      expect(await runs.failStale(new Date('1980-01-01'), 'STALE', 'died')).toBe(1);
      expect(await runs.findOwned(dead.id, userId)).toMatchObject({
        status: RuntimeCrawlStatus.FAILED,
        errorCode: 'STALE',
        errorMessage: 'died',
      });
      await runs.update(dead.id, { completedAt: null });

      expect(await runs.deleteFinishedBefore(new Date('1980-01-01'))).toBe(1);
      expect((await runs.listByUser(userId, 5)).map((run) => run.id)).toEqual([alive.id]);
    });
  });

  describe('RuntimeCrawlPageRepository', () => {
    it('stores pages with their json and reads one more than asked, after the ordinal', async () => {
      const repo = new RuntimeCrawlPageRepository(database.prisma);
      const run = await start(randomUUID(), new Date('2026-03-01'));
      await repo.createMany(run.id, []);
      await repo.createMany(
        run.id,
        [3, 1, 2, 4].map((ordinal) => ({
          ordinal,
          url: `https://a.example/${String(ordinal)}`,
          title: null,
          text: 'bo\u0000dy',
          textTruncated: false,
          links: ['https://a.example/x'],
          discoveryMethod: 'link',
          injectionFlags: [],
        })),
      );

      const pages = await repo.listAfter(run.id, 1, 1);

      expect(pages.map((found) => found.ordinal)).toEqual([2, 3]);
      expect(pages[0]).toMatchObject({ text: 'body', links: ['https://a.example/x'] });
    });
  });
});
