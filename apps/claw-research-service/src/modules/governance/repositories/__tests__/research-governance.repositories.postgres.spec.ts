import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { ResearchClaimRepository } from '../../../validation/repositories/research-claim.repository';
import { ResearchGovernanceConfigRepository } from '../research-governance-config.repository';
import { ResearchPlanLimitRepository } from '../research-plan-limit.repository';

describe.skipIf(!specDatabaseUrl)('governance settings and claims on PostgreSQL', () => {
  let database: ReturnType<typeof connectSpecDatabase>;

  beforeAll(() => {
    database = connectSpecDatabase();
  });
  afterAll(async () => database.close());

  describe('ResearchGovernanceConfigRepository', () => {
    it('creates the one settings row and then updates it, json included', async () => {
      const repo = new ResearchGovernanceConfigRepository(database.prisma);

      await repo.upsert({ fallbackMaxDepth: 2 });
      await repo.upsert({ fallbackMaxDepth: 4, unitCosts: { pageFetch: 7 } });

      expect(await repo.find()).toMatchObject({
        fallbackMaxDepth: 4,
        unitCosts: { pageFetch: 7 },
      });
    });
  });

  describe('ResearchPlanLimitRepository', () => {
    it('adds only new plans, upserts one and removes it', async () => {
      const repo = new ResearchPlanLimitRepository(database.prisma);
      const [a, b] = [`a-${randomUUID()}`, `b-${randomUUID()}`];
      expect(await repo.createMissing([{ planSlug: b, maxDepth: 1 }])).toBe(1);
      expect(
        await repo.createMissing([
          { planSlug: b, maxDepth: 5 },
          { planSlug: a, maxDepth: 2 },
        ]),
      ).toBe(1);
      await repo.upsert({ planSlug: a, maxDepth: 3, monthlyBudgetMicroUsd: 9n });
      const mine = (await repo.list()).filter((row) => [a, b].includes(row.planSlug));

      expect(mine).toMatchObject([
        { planSlug: a, maxDepth: 3, monthlyBudgetMicroUsd: 9n },
        { planSlug: b, maxDepth: 1, monthlyBudgetMicroUsd: null },
      ]);
      expect(await repo.remove(a)).toBe(1);
      expect(await repo.remove(a)).toBe(0);
    });
  });

  describe('ResearchClaimRepository', () => {
    it('writes claims with and without edges, and sweeps old claims with them', async () => {
      const repo = new ResearchClaimRepository(database.prisma);
      const userId = randomUUID();
      const { id: runId } = await database.prisma.orm.public.ResearchRun.create({
        userId,
        workflow: 'SEARCH_ONLY',
        intent: 'i',
      });
      const claim = (claimKey: string, evidence: number, createdAt: Date) => ({
        runId,
        userId,
        claimKey,
        text: 'te\u0000xt',
        status: 'SUPPORTED',
        explanation: 'e',
        createdAt,
        evidence: Array.from({ length: evidence }, () => ({
          relation: 'SUPPORTS',
          url: 'u',
          quote: 'q',
        })),
      });

      expect(
        await repo.createClaims([
          claim('with', 2, new Date('1971-01-01')),
          claim('without', 0, new Date('2026-01-01')),
        ]),
      ).toBe(2);
      const stored = await database.prisma.orm.public.ResearchClaim.where({ runId })
        .include('evidence')
        .orderBy((row) => row.claimKey.asc())
        .all();
      expect(stored.map((row) => [row.claimKey, row.text, row.evidence.length])).toEqual([
        ['with', 'text', 2],
        ['without', 'text', 0],
      ]);

      expect(await repo.deleteOlderThan(new Date('1980-01-01'))).toBe(1);
      expect(await database.prisma.orm.public.ResearchClaim.where({ runId }).all()).toHaveLength(1);
    });
  });
});
