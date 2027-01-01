import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ResearchWorkflowKind, SearchProviderKind } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { SearchProviderTemplateRepository } from '../../../search/repositories/search-provider-template.repository';
import { SearchProviderRepository } from '../../../search/repositories/search-provider.repository';
import { SearchRunRepository } from '../../../search/repositories/search-run.repository';
import { ResearchRunRepository } from '../research-run.repository';
import { ResearchSourceRepository } from '../research-source.repository';

describe.skipIf(!specDatabaseUrl)('research and search run repositories on PostgreSQL', () => {
  let database: ReturnType<typeof connectSpecDatabase>;

  beforeAll(() => {
    database = connectSpecDatabase();
  });
  afterAll(async () => database.close());

  describe('ResearchRunRepository and ResearchSourceRepository', () => {
    it('keeps runs and sources to their owner and thread, and sweeps old sources', async () => {
      const runs = new ResearchRunRepository(database.prisma);
      const sources = new ResearchSourceRepository(database.prisma);
      const [userId, threadId] = [randomUUID(), randomUUID()];
      const make = (startedAt: Date) =>
        runs.create({
          userId,
          workflow: ResearchWorkflowKind.SEARCH_ONLY,
          intent: 'in\u0000tent',
          startedAt,
        });
      const older = await make(new Date('2026-01-01'));
      const newer = await make(new Date('2026-02-01'));
      await runs.update(newer.id, { bundle: { n: 1 } });

      expect(await runs.findById(newer.id, userId)).toMatchObject({
        intent: 'intent',
        bundle: { n: 1 },
      });
      expect(await runs.findById(newer.id, randomUUID())).toBeNull();
      expect((await runs.listByUser(userId, 5)).map((run) => run.id)).toEqual([newer.id, older.id]);
      await expect(runs.update(randomUUID(), { intent: 'x' })).rejects.toThrow('ResearchRun');

      const source = (url: string, createdAt: Date, owner = userId) => ({
        runId: newer.id,
        userId: owner,
        threadId,
        url,
        canonicalKey: url,
        host: 'a.example',
        excerpt: 'e',
        contentHash: 'h',
        discoveredVia: 'search',
        createdAt,
      });
      expect(
        await sources.createMany([
          source('u1', new Date('1971-01-01')),
          source('u2', new Date('2026-03-01')),
          source('u3', new Date('2026-04-01')),
          source('u4', new Date('2026-05-01'), randomUUID()),
        ]),
      ).toBe(4);
      const recent = await sources.findRecentByThread(userId, threadId, new Date('2000-01-01'), 5);
      expect(recent.map((found) => found.url)).toEqual(['u3', 'u2']);
      expect(await sources.findByRun(newer.id, userId, 10)).toHaveLength(3);
      expect(await sources.deleteOlderThan(new Date('1980-01-01'))).toBe(1);
      expect(await sources.findByRun(newer.id, userId, 10)).toHaveLength(2);
    });
  });

  describe('SearchRunRepository, providers and templates', () => {
    it('reads runs for their owner and counts them per provider', async () => {
      const providers = new SearchProviderRepository(database.prisma);
      const runs = new SearchRunRepository(database.prisma);
      const provider = await providers.create({
        kind: SearchProviderKind.EXA,
        name: `spec-${randomUUID()}`,
        baseUrl: 'https://a.example',
        enabled: false,
      });
      const userId = randomUUID();
      const older = await runs.create({
        providerId: provider.id,
        userId,
        query: 'q\u0000',
        startedAt: new Date('2026-01-01'),
      });
      const newer = await runs.create({ providerId: provider.id, userId, query: 'two' });
      await runs.update(older.id, { resultCount: 2, results: [{ url: 'u' }] });

      expect(await runs.findById(older.id, userId)).toMatchObject({
        query: 'q',
        resultCount: 2,
        results: [{ url: 'u' }],
      });
      expect(await runs.findById(older.id, randomUUID())).toBeNull();
      expect((await runs.listByUser(userId, 5)).map((run) => run.id)).toEqual([newer.id, older.id]);
      expect(await providers.countRuns(provider.id)).toBe(2);
      await expect(runs.update(randomUUID(), { resultCount: 1 })).rejects.toThrow('SearchRun');
      await providers.delete(provider.id);
    });

    it('changes several providers together or none, and lists the rows of a template', async () => {
      const providers = new SearchProviderRepository(database.prisma);
      const templates = new SearchProviderTemplateRepository(database.prisma);
      const slug = `t-${randomUUID()}`;
      const template = await templates.create({
        slug,
        vendor: 'spec',
        label: 'Spec',
        kind: SearchProviderKind.EXA,
        baseUrl: 'https://a.example',
      });
      const made = await providers.create({
        kind: SearchProviderKind.EXA,
        name: `spec-${randomUUID()}`,
        baseUrl: 'https://a.example',
        enabled: false,
        templateId: template.id,
      });

      await templates.update(template.id, { label: 'Changed' });
      expect((await templates.findBySlug(slug))?.label).toBe('Changed');
      expect((await templates.findById(template.id))?.slug).toBe(slug);
      expect((await templates.findManyBySlugs([slug])).map((row) => row.id)).toEqual([template.id]);
      expect((await templates.list()).map((row) => row.id)).toContain(template.id);
      await expect(templates.update(randomUUID(), { label: 'x' })).rejects.toThrow(
        'SearchProviderTemplate',
      );
      expect(await providers.findTemplateMadeBySlugs([slug])).toMatchObject([
        { id: made.id, template: { slug } },
      ]);

      await expect(
        providers.updateAll([
          { id: made.id, data: { priority: 3 } },
          { id: randomUUID(), data: { priority: 4 } },
        ]),
      ).rejects.toThrow('SearchProvider');
      expect((await providers.findById(made.id))?.priority).toBe(100);
      expect(
        (await providers.updateAll([{ id: made.id, data: { priority: 3 } }]))[0]?.priority,
      ).toBe(3);
      await providers.delete(made.id);
    });
  });
});
