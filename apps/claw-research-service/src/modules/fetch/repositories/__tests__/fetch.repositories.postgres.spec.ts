import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { FetchStrategyKind } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { FetchJobRepository } from '../fetch-job.repository';
import { FetchStrategyConfigRepository } from '../fetch-strategy-config.repository';
import { HostStrategyMemoryRepository } from '../host-strategy-memory.repository';
import { PageCacheRepository } from '../page-cache.repository';

describe.skipIf(!specDatabaseUrl)('fetch repositories on PostgreSQL', () => {
  let database: ReturnType<typeof connectSpecDatabase>;

  beforeAll(() => {
    database = connectSpecDatabase();
  });
  afterAll(async () => database.close());

  describe('HostStrategyMemoryRepository', () => {
    it('counts successes and failures of a host, keeping the preferred way on a failure', async () => {
      const repo = new HostStrategyMemoryRepository(database.prisma);
      const host = `${randomUUID()}.example`;

      await repo.recordSuccess(host, FetchStrategyKind.HTTP_PLAIN);
      await repo.recordFailure(host, FetchStrategyKind.HTTP_PLAIN, 'captcha');
      await repo.recordFailure(host, FetchStrategyKind.CRAWL4AI, 'http-429');
      expect(await repo.findByHost(host)).toMatchObject({
        preferredKind: FetchStrategyKind.HTTP_PLAIN,
        successCount: 1,
        consecutiveFailures: 2,
        lastBlockSignal: 'http-429',
      });

      await repo.recordSuccess(host, FetchStrategyKind.CRAWL4AI);
      expect(await repo.findByHost(host)).toMatchObject({
        preferredKind: FetchStrategyKind.CRAWL4AI,
        successCount: 2,
        consecutiveFailures: 0,
        lastBlockSignal: null,
      });
    });

    it('starts a host that failed first with one failure and no success', async () => {
      const repo = new HostStrategyMemoryRepository(database.prisma);
      const host = `${randomUUID()}.example`;

      await repo.recordFailure(host, FetchStrategyKind.HTTP_PLAIN, 'blocked');

      expect(await repo.findByHost(host)).toMatchObject({
        successCount: 0,
        consecutiveFailures: 1,
        lastBlockSignal: 'blocked',
      });
      expect(await repo.findByHost(`${randomUUID()}.example`)).toBeNull();
    });
  });

  describe('FetchStrategyConfigRepository', () => {
    it('lists by tier, only enabled ones for the chain, and changes one by kind', async () => {
      const repo = new FetchStrategyConfigRepository(database.prisma);
      const dear = FetchStrategyKind.FIRECRAWL;
      const cheap = FetchStrategyKind.ARCHIVE_SNAPSHOT;
      for (const [kind, tier] of [
        [dear, 902],
        [cheap, 901],
      ] as const) {
        if ((await repo.findByKind(kind)) === null) {
          await repo.create({ kind, tier, enabled: false });
        }
        await repo.update(kind, { tier, enabled: false });
      }
      const mine = (rows: Array<{ kind: FetchStrategyKind }>): FetchStrategyKind[] =>
        rows.map((row) => row.kind).filter((kind) => kind === dear || kind === cheap);

      expect(mine(await repo.listAll())).toEqual([cheap, dear]);
      expect(mine(await repo.listEnabledByTier())).toEqual([]);
      await repo.update(dear, { enabled: true, publicConfig: { region: 'eu' } });
      expect(mine(await repo.listEnabledByTier())).toEqual([dear]);
      expect((await repo.findByKind(dear))?.publicConfig).toEqual({ region: 'eu' });
    });
  });

  describe('PageCacheRepository', () => {
    const page = (url: string, expiresAt: Date, pictureUrl?: string) => ({
      key: url,
      url,
      finalUrl: `${url}/final`,
      httpStatus: 200,
      content: 'te\u0000xt',
      links: [`${url}/a`],
      byteSize: 4,
      expiresAt,
      ...(pictureUrl === undefined ? {} : { pictureUrl }),
    });

    it('writes once per key, clears an old picture and finds pictures of fresh pages only', async () => {
      const repo = new PageCacheRepository(database.prisma);
      const fresh = `https://${randomUUID()}.example`;
      const old = `https://${randomUUID()}.example`;
      await repo.upsert(fresh, page(fresh, new Date('2999-01-01'), `${fresh}/p.png`));
      await repo.upsert(old, page(old, new Date('2001-01-01'), `${old}/p.png`));

      expect((await repo.findByKey(fresh))?.content).toBe('text');
      expect(await repo.findPictures([], [`${fresh}/final`, `${old}/final`])).toEqual([
        { key: fresh, finalUrl: `${fresh}/final`, pictureUrl: `${fresh}/p.png` },
      ]);

      await repo.upsert(fresh, { ...page(fresh, new Date('2999-01-01')), title: 'new' });
      expect(await repo.findByKey(fresh)).toMatchObject({ title: 'new', pictureUrl: null });
      expect(await repo.findPictures([fresh], [])).toEqual([]);
    });

    it('sweeps the oldest expired pages in bounded steps and keeps the fresh ones', async () => {
      const repo = new PageCacheRepository(database.prisma);
      const [first, second, fresh] = [randomUUID(), randomUUID(), randomUUID()];
      await repo.upsert(first, page(first, new Date('1971-01-01')));
      await repo.upsert(second, page(second, new Date('1972-01-01')));
      await repo.upsert(fresh, page(fresh, new Date('2999-01-01')));
      const cutoff = new Date('1980-01-01');

      expect(await repo.deleteExpiredBatch(cutoff, 1)).toBe(1);
      expect(await repo.findByKey(first)).toBeNull();
      expect(await repo.deleteExpiredBatch(cutoff, 10)).toBe(1);
      expect(await repo.deleteExpiredBatch(cutoff, 10)).toBe(0);
      expect(await repo.deleteExpired()).toBeGreaterThanOrEqual(0);
      expect(await repo.findByKey(fresh)).not.toBeNull();
    });
  });

  describe('FetchJobRepository', () => {
    it('keeps a job to its owner, lists without page text and sweeps old records', async () => {
      const repo = new FetchJobRepository(database.prisma);
      const userId = randomUUID();
      const old = await repo.create({
        userId,
        url: 'https://a.example/1',
        startedAt: new Date('1971-01-01'),
      });
      const recent = await repo.create({ userId, url: 'https://a.example/2' });
      await repo.update(recent.id, { content: 'bo\u0000dy', links: ['x'], byteSize: 4 });

      expect((await repo.findById(recent.id, userId))?.content).toBe('body');
      expect(await repo.findById(recent.id, randomUUID())).toBeNull();
      const listed = await repo.listByUser(userId, 10);
      expect(listed.map((job) => job.id)).toEqual([recent.id, old.id]);
      expect(listed[0]).not.toHaveProperty('content');
      await expect(repo.update(randomUUID(), { title: 'x' })).rejects.toThrow('FetchJob');

      expect(await repo.deleteStartedBeforeBatch(new Date('1980-01-01'), 10)).toBe(1);
      expect(await repo.deleteStartedBeforeBatch(new Date('1980-01-01'), 10)).toBe(0);
      expect((await repo.listByUser(userId, 10)).map((job) => job.id)).toEqual([recent.id]);
    });
  });
});
