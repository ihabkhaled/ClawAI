import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { ResearchDisclosureConsentRepository } from '../research-disclosure-consent.repository';
import { ResearchJobSettingsRepository } from '../research-job-settings.repository';
import { ResearchPublicArtifactRepository } from '../research-public-artifact.repository';

describe.skipIf(!specDatabaseUrl)('deep research settings and records on PostgreSQL', () => {
  let database: ReturnType<typeof connectSpecDatabase>;

  beforeAll(() => {
    database = connectSpecDatabase();
  });
  afterAll(async () => database.close());

  describe('ResearchJobSettingsRepository', () => {
    it('marks the worker alive without moving the settings time', async () => {
      const repo = new ResearchJobSettingsRepository(database.prisma);
      await repo.markWorkerSeen(new Date('2026-01-01'));
      await repo.upsertConfig({ maxQueuedJobs: 12, platformMonthlyBudgetMicroUsd: null });
      const before = await repo.findConfig();

      await repo.markWorkerSeen(new Date('2026-02-01'));

      expect(await repo.findConfig()).toMatchObject({
        maxQueuedJobs: 12,
        platformMonthlyBudgetMicroUsd: null,
        workerSeenAt: new Date('2026-02-01'),
        updatedAt: before?.updatedAt,
      });
    });

    it('upserts and removes a plan row', async () => {
      const repo = new ResearchJobSettingsRepository(database.prisma);
      const planSlug = `plan-${randomUUID()}`;
      await repo.upsertPlan({ planSlug, monthlyJobs: 1 });
      await repo.upsertPlan({ planSlug, monthlyJobs: 4, maxCostMicroUsd: 5n });

      expect((await repo.listPlans()).find((row) => row.planSlug === planSlug)).toMatchObject({
        monthlyJobs: 4,
        maxCostMicroUsd: 5n,
      });
      await repo.removePlan(planSlug);
      expect((await repo.listPlans()).map((row) => row.planSlug)).not.toContain(planSlug);
    });
  });

  describe('ResearchDisclosureConsentRepository', () => {
    it('keeps withdrawn consents as history and answers only the live one as active', async () => {
      const repo = new ResearchDisclosureConsentRepository(database.prisma);
      const [jobId, userId] = [randomUUID(), randomUUID()];
      const record = (decision: string) =>
        repo.record({
          jobId,
          userId,
          inputHash: 'h',
          scope: 'REPORT',
          recipientCategories: ['model'],
          categories: ['topic'],
          purpose: 'p',
          disclosureVersion: '1',
          locale: 'en',
          decision,
        });
      await record('first');
      await database.prisma.orm.public.ResearchDisclosureConsent.where({ jobId }).updateAndCount({
        decidedAt: new Date('2000-01-01'),
      });
      await record('second');

      expect((await repo.findActive(jobId, userId))?.decision).toBe('second');
      expect(await repo.findActive(jobId, randomUUID())).toBeNull();
      expect((await repo.findActive(jobId, userId, 'h'))?.decision).toBe('second');
      expect(await repo.findActive(jobId, userId, 'another text')).toBeNull();
      expect(await repo.withdraw(jobId, userId, new Date('2026-03-01'))).toBe(2);
      expect(await repo.withdraw(jobId, userId, new Date('2026-03-01'))).toBe(0);
      expect(await repo.findActive(jobId, userId)).toBeNull();
      expect((await repo.findLatest(jobId, userId))?.decision).toBe('second');
    });
  });

  describe('ResearchPublicArtifactRepository', () => {
    it('replaces by key, reads only fresh rows and sweeps old ones', async () => {
      const repo = new ResearchPublicArtifactRepository(database.prisma);
      const [key, old] = [randomUUID(), randomUUID()];
      await repo.save(key, [{ url: 'a' }] as never, new Date('2026-01-01'));
      await repo.save(key, [{ url: 'b' }] as never, new Date('2026-02-01'));
      await repo.save(old, [], new Date('1971-01-01'));

      expect((await repo.findFresh(key, new Date('2026-01-15')))?.sources).toEqual([{ url: 'b' }]);
      expect(await repo.findFresh(key, new Date('2026-03-01'))).toBeNull();
      expect(await repo.deleteOlderThan(new Date('1980-01-01'))).toBe(1);
      expect(await repo.findFresh(old, new Date('1970-01-01'))).toBeNull();
    });
  });
});
