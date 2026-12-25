import { describe, expect, it, vi } from 'vitest';

import { SerpApiDailyBudgetService } from '../serpapi-daily-budget.service';
import type { RedisService } from '../../../../infrastructure/redis/redis.service';

const NOW = new Date('2026-12-25T23:59:00Z');

const budgetOver = (add: () => Promise<number>) => {
  const addToCounterBounded = vi.fn<(key: string) => Promise<number>>(add);
  const redis = { addToCounterBounded } as unknown as RedisService;
  return { budget: new SerpApiDailyBudgetService(redis), addToCounterBounded };
};

describe('SerpApiDailyBudgetService', () => {
  it('allows calls up to the default of 8 a day, which fits 250 a month', async () => {
    let used = 0;
    const { budget, addToCounterBounded } = budgetOver(async () => (used += 1));
    const taken: boolean[] = [];
    for (let call = 0; call < 10; call += 1) {
      taken.push(await budget.tryTake(NOW));
    }

    expect(taken.filter(Boolean)).toHaveLength(8);
    expect(addToCounterBounded.mock.calls[0]?.[0]).toBe('research:serpapi:calls:2026-12-25');
  });

  it('refuses when the counter cannot be read, so the quota is never spent blind', async () => {
    const { budget } = budgetOver(async () => {
      throw new Error('redis down');
    });

    await expect(budget.tryTake(NOW)).resolves.toBe(false);
  });
});
