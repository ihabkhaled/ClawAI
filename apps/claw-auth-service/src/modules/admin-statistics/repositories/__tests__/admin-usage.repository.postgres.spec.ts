import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  later,
  ownEpoch,
  seedUser,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-factories.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { UsageAttributionRepository } from '../../../usage-attribution/repositories/usage-attribution.repository';
import {
  UsageBillingKind,
  UsageLeaderboardDimension,
  UsageRequestSortField,
  UsageSortField,
} from '../../enums/usage-cost-kind.enum';
import { type ExplorerScope } from '../../types/admin-usage-explorer.types';
import { AdminObservabilityRepository } from '../admin-observability.repository';
import { AdminUsageAnalyticsRepository } from '../admin-usage-analytics.repository';
import { AdminUsageExplorerRepository } from '../admin-usage-explorer.repository';

const DAY = 86_400_000;
const hourOf = (at: Date): Date => new Date(Math.floor(at.getTime() / 3_600_000) * 3_600_000);

describe.skipIf(!specDatabaseUrl)('admin usage repositories on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let explorer: AdminUsageExplorerRepository;
  // A window of this spec's own, so whole-table sums hold only its rows.
  const from = ownEpoch();
  const to = later(from, DAY);
  let userId: string;
  let email: string;

  const add = (over: Record<string, unknown>) => {
    const id = randomUUID();
    return prisma.orm.public.WeightedUsageRecord.create({
      userId,
      reservationId: id,
      requestId: id,
      provider: 'local-ollama',
      model: 'm1',
      state: 'FINALIZED',
      rawInputTokens: 10,
      rawCachedTokens: 2,
      rawCacheWriteTokens: 1,
      rawOutputTokens: 5,
      rawReasoningTokens: 3,
      weightedTokens: 100,
      toolCallCount: 1,
      dayKey: 'd',
      weekKey: 'w',
      monthKey: 'm',
      createdAt: later(from, 3_600_000),
      ...over,
    });
  };

  beforeAll(async () => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
    explorer = new AdminUsageExplorerRepository(prisma);
    const user = await seedUser(prisma);
    userId = user.id;
    email = user.email;
    await add({ workflow: 'chat', actualCostMicroUsd: 500n, clientKind: 'CLI' });
    await add({ model: 'm2', isPayg: true, estimatedCostMicroUsd: 40n, creditGrantMicroUsd: 7n });
    await add({ model: 'm2', isFreeAllowance: true, createdAt: later(from, 7_200_000) });
    await add({ state: 'RELEASED', actualCostMicroUsd: 999n });
  });

  afterAll(async () => close());

  const scope = (over: Partial<ExplorerScope> = {}): ExplorerScope => ({
    userId: null,
    from,
    to,
    provider: null,
    model: null,
    workflow: null,
    billing: null,
    ...over,
  });

  describe('AdminUsageExplorerRepository', () => {
    it('sums the window without released rows and narrows by every filter', async () => {
      expect(await explorer.totals(scope())).toMatchObject({
        requests: 3,
        input_tokens: 39n,
        output_tokens: 24n,
        weighted_tokens: 300n,
        tool_calls: 3n,
        actual_micro_usd: '500',
        estimated_micro_usd: '40',
        priced_requests: 1,
        fallback_requests: 1,
        credit_requests: 1,
        allowance_requests: 1,
        credit_spend_micro_usd: '7',
      });
      const requests = async (over: Partial<ExplorerScope>) =>
        (await explorer.totals(scope(over)))?.requests;
      expect(await requests({ userId })).toBe(3);
      expect(await requests({ provider: 'LOCAL_OLLAMA', model: 'm2' })).toBe(2);
      expect(await requests({ workflow: 'UNKNOWN' })).toBe(2);
      expect(await requests({ billing: UsageBillingKind.CREDIT })).toBe(1);
      expect(await requests({ billing: UsageBillingKind.ALLOWANCE })).toBe(1);
      expect(await requests({ billing: UsageBillingKind.PLAN })).toBe(1);
      expect(await requests({ billing: UsageBillingKind.UNMETERED })).toBe(0);
    });

    it('groups, searches and pages every dimension', async () => {
      const page = (
        dimension: UsageLeaderboardDimension,
        search: string | null = null,
        cursor: { v: string; id: string } | null = null,
        descending = true,
      ) =>
        explorer.groupPage({
          scope: scope(),
          dimension,
          search,
          sort: UsageSortField.REQUESTS,
          descending,
          limit: 10,
          cursor,
        });

      const models = await page(UsageLeaderboardDimension.MODEL);
      expect(models.map((row) => [row.group_key, row.requests])).toEqual([
        ['LOCAL_OLLAMA/m2', 2],
        ['LOCAL_OLLAMA/m1', 1],
      ]);
      const first = models[0]!;
      const after = await page(UsageLeaderboardDimension.MODEL, null, {
        v: first.sort_val,
        id: first.group_key,
      });
      expect(after.map((row) => row.model)).toEqual(['m1']);
      const before = await page(
        UsageLeaderboardDimension.MODEL,
        null,
        { v: '1', id: 'LOCAL_OLLAMA/m1' },
        false,
      );
      expect(before.map((row) => row.model)).toEqual(['m2']);
      expect(await page(UsageLeaderboardDimension.MODEL, 'm%')).toEqual([]);
      expect(await page(UsageLeaderboardDimension.PROVIDER, 'ollama')).toHaveLength(1);
      expect(await page(UsageLeaderboardDimension.WORKFLOW, 'cha')).toHaveLength(1);
      const users = await page(UsageLeaderboardDimension.USER, email);
      expect(users[0]).toMatchObject({ group_key: userId, email });
      expect(await explorer.distinctUsers(scope(), null)).toBe(1);
      expect(await explorer.distinctUsers(scope(), 'nobody-like-this')).toBe(0);
    });

    it('buckets, splits by client, lists requests and options', async () => {
      const hourly = await explorer.series(scope(), true);
      expect(hourly.map((row) => [row.bucket_start, row.requests])).toEqual([
        [hourOf(later(from, 3_600_000)), 2],
        [hourOf(later(from, 7_200_000)), 1],
      ]);
      expect((await explorer.series(scope(), false)).length).toBeGreaterThanOrEqual(1);
      const clients = await explorer.byClient(scope());
      expect(clients.map((row) => [row.client_kind, row.requests])).toEqual([
        [null, 2],
        ['CLI', 1],
      ]);
      const list = (search: string | null, cursor: { v: string; id: string } | null = null) =>
        explorer.requestPage({
          scope: scope(),
          search,
          sort: UsageRequestSortField.COST,
          descending: true,
          limit: 2,
          cursor,
        });
      const top = await list(null);
      expect(top.map((row) => row.cost_micro_usd)).toEqual(['500', '40']);
      expect(top[0]).toMatchObject({ input_tokens: 13, output_tokens: 8, cost_kind: 'PRICED' });
      const rest = await list(null, { v: top[1]!.sort_val, id: top[1]!.id });
      expect(rest.map((row) => row.billing)).toEqual(['ALLOWANCE']);
      expect(await list('m2')).toHaveLength(2);
      expect((await explorer.providerOptions(scope())).map((o) => o.value)).toEqual([
        'LOCAL_OLLAMA',
      ]);
      expect((await explorer.modelOptions(scope())).map((o) => o.value)).toEqual(['m2', 'm1']);
      expect((await explorer.workflowOptions(scope())).map((o) => o.value)).toEqual([
        'UNKNOWN',
        'chat',
      ]);
      expect(await explorer.findUserIdentity(userId)).toMatchObject({ email, role: 'USER' });
      expect(await explorer.findUserIdentity('missing')).toBeNull();
    });
  });

  describe('AdminUsageAnalyticsRepository', () => {
    it('reads totals, breakdowns, tools and emails for the window', async () => {
      const repository = new AdminUsageAnalyticsRepository(prisma);
      const window = { userId: null, from, to };

      expect((await repository.totals(window))?.requests).toBe(3);
      expect(await repository.creditSums(window)).toEqual({
        credit_requests: 1,
        free_requests: 1,
        wallet_micro_usd: '7',
      });
      expect(await repository.activeUsers({ ...window, userId })).toBe(1);
      expect((await repository.byModel(window, 10)).map((r) => r.model).sort()).toEqual([
        'm1',
        'm2',
      ]);
      expect((await repository.byUser(window, 10)).map((r) => r.user_id)).toEqual([userId]);
      expect(await repository.byWorkflow(window, 10)).toEqual([
        { workflow: null, requests: 2 },
        { workflow: 'chat', requests: 1 },
      ]);
      expect((await repository.byClient(window)).map((r) => r.requests)).toEqual([2, 1]);
      expect(await repository.series(window, 'HOUR')).toHaveLength(2);
      expect(await repository.series(window, 'DAY')).not.toHaveLength(0);

      const consumed = (feature: 'WEB_SEARCH' | 'WEB_FETCH') =>
        prisma.orm.public.FeatureUsageRecord.create({
          userId,
          feature,
          window: 'DAY',
          periodKey: 'p',
          requestId: randomUUID(),
          state: 'CONSUMED',
          consumedAt: later(from, 1000),
        });
      await consumed('WEB_SEARCH');
      await consumed('WEB_FETCH');
      await consumed('WEB_FETCH');
      expect(await repository.tools(window, 10)).toEqual([
        { feature: 'WEB_FETCH', count: 2 },
        { feature: 'WEB_SEARCH', count: 1 },
      ]);
      expect(await repository.tools({ ...window, userId: 'nobody' }, 10)).toEqual([]);
      expect((await repository.emailsFor([userId])).get(userId)).toBe(email);
      expect((await repository.emailsFor([])).size).toBe(0);
    });
  });

  describe('AdminObservabilityRepository and UsageAttributionRepository', () => {
    it('splits the window by client', async () => {
      const repository = new AdminObservabilityRepository(prisma);

      const clients = await repository.byClient({ ...scope(), plan: null });
      expect(clients.map((row) => [row.client_kind, row.requests])).toEqual([
        [null, 2],
        ['CLI', 1],
      ]);
    });

    it('attributes the sums by workflow, model, client and user', async () => {
      const repository = new UsageAttributionRepository(prisma);
      const window = { from, to };

      const byModel = await repository.sumByModel([userId], window);
      expect(byModel.find((row) => row.key.model === 'm2')).toMatchObject({
        requests: 2,
        inputTokens: 26,
        outputTokens: 16,
        weightedTokens: 200,
      });
      expect(await repository.sumByWorkflow([userId], window)).toHaveLength(2);
      expect((await repository.sumByClient([userId], window)).map((r) => r.key.client)).toContain(
        'CLI',
      );
      expect(await repository.sumByUser([userId], window)).toEqual([
        expect.objectContaining({ key: { userId }, requests: 3 }),
      ]);
      expect(await repository.sumByUser(['nobody'], window)).toEqual([]);
    });
  });
});
