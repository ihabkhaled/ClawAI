import { describe, expect, it, vi } from 'vitest';

import { SearchDailyBudgetService } from '../search-daily-budget.service';
import type { RedisService } from '../../../../infrastructure/redis/redis.service';

const NOW = new Date('2026-12-25T23:59:00Z');

const row = (
  kind: string,
  vendor: string | null = null,
  costMicroUsdPerCall: number | null = null,
) => ({ id: `${kind}-row`, kind, vendor, costMicroUsdPerCall }) as never;

const budgetOver = (add: () => Promise<number>) => {
  const addToCounterBounded = vi.fn<(key: string) => Promise<number>>(add);
  const redis = { addToCounterBounded } as unknown as RedisService;
  return { budget: new SearchDailyBudgetService(redis), addToCounterBounded };
};

/** One counter per key, as Redis holds them. */
const counters = () => {
  const used = new Map<string, number>();
  const redis = {
    addToCounterBounded: async (key: string, delta: number) => {
      used.set(key, (used.get(key) ?? 0) + delta);
      return used.get(key);
    },
  } as unknown as RedisService;
  return { budget: new SearchDailyBudgetService(redis), used };
};

describe('SearchDailyBudgetService', () => {
  it('allows SerpAPI up to its default of 8 a day, which fits 250 a month', async () => {
    let used = 0;
    const { budget, addToCounterBounded } = budgetOver(async () => (used += 1));
    const taken: boolean[] = [];
    for (let call = 0; call < 10; call += 1) {
      taken.push(await budget.tryTake(row('SERPAPI'), NOW));
    }

    expect(taken.filter(Boolean)).toHaveLength(8);
    expect(addToCounterBounded.mock.calls[0]?.[0]).toBe('research:serpapi:calls:2026-12-25');
  });

  it.each(['TAVILY', 'EXA', 'FIRECRAWL', 'BRAVE', 'GENERIC_HTTP'])(
    'stops %s at the paid-vendor limit of 5000 a day',
    async (kind) => {
      let used = 4_999;
      const { budget } = budgetOver(async () => (used += 1));

      await expect(budget.tryTake(row(kind, 'acme'), NOW)).resolves.toBe(true);
      await expect(budget.tryTake(row(kind, 'acme'), NOW)).resolves.toBe(false);
    },
  );

  it('counts each vendor on its own, and the rows of one custom vendor together', async () => {
    const { budget, used } = counters();
    await budget.tryTake(row('TAVILY'), NOW);
    await budget.tryTake(row('GENERIC_HTTP', 'serpent'), NOW);
    await budget.tryTake(row('GENERIC_HTTP', 'serpent'), NOW);
    await budget.tryTake(row('GENERIC_HTTP'), NOW);

    expect(Object.fromEntries(used)).toEqual({
      'research:search:calls:TAVILY:2026-12-25': 1,
      'research:search:calls:serpent:2026-12-25': 2,
      'research:search:calls:GENERIC_HTTP-row:2026-12-25': 1,
    });
  });

  it('takes nothing for a free provider, and counts one that names a price', async () => {
    const { budget, used } = counters();
    await expect(budget.tryTake(row('SEARXNG'), NOW)).resolves.toBe(true);
    await expect(budget.tryTake(row('OLLAMA_WEB'), NOW)).resolves.toBe(true);
    expect(used.size).toBe(0);

    await budget.tryTake(row('OLLAMA_WEB', null, 100), NOW);
    expect(used.size).toBe(1);
  });

  it.each(['SERPAPI', 'EXA'])(
    'refuses %s when the counter cannot be read, so money is never spent blind',
    async (kind) => {
      const { budget } = budgetOver(async () => {
        throw new Error('redis down');
      });

      await expect(budget.tryTake(row(kind), NOW)).resolves.toBe(false);
    },
  );
});
