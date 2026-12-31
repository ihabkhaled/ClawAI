import { describe, expect, it, vi } from 'vitest';

import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { SearchDailyBudgetService } from '../search-daily-budget.service';
import { SearchExecutionService } from '../search-execution.service';
import { SearchProviderHealthService } from '../search-provider-health.service';

const row = (id: string, kind: SearchProviderKind) => ({
  id,
  name: id,
  kind,
  enabled: true,
  status: 'ACTIVE',
  publicConfig: {},
  allowlistDomains: [],
  blocklistDomains: [],
  baseUrl: 'https://vendor.example',
  timeoutMs: 5_000,
  priority: 1,
  archivedAt: null,
  creditExhaustedAt: null,
  costMicroUsdPerCall: null,
  vendor: null,
  templateId: null,
});

const serviceWith = (asked: string[], dailyBudget?: unknown): SearchExecutionService =>
  new SearchExecutionService(
    {
      findEnabled: vi.fn(async () => [
        row('google', SearchProviderKind.SERPAPI),
        row('exa', SearchProviderKind.EXA),
      ]),
    } as never,
    {
      create: vi.fn(async () => ({ id: 'run-1', userId: 'user-1', providerId: 'exa' })),
      update: vi.fn(async () => ({})),
    } as never,
    { buildContext: vi.fn(async () => ({ credentials: {}, publicConfig: {} })) } as never,
    {
      getAdapter: (kind: string) => ({
        search: async () => {
          asked.push(kind);
          return { results: [], latencyMs: 1 };
        },
      }),
    } as never,
    { reserve: vi.fn(async () => {}), settle: vi.fn(async () => {}) } as never,
    new SearchProviderHealthService(),
    {} as never,
    undefined,
    undefined,
    undefined,
    undefined,
    dailyBudget as never,
  );

describe('the daily cap on paid search', () => {
  it('leaves a capped row out, without calling it, once its day is spent', async () => {
    const asked: string[] = [];
    const tryTake = vi.fn(async (provider: { kind: string }) => provider.kind !== 'SERPAPI');
    const service = serviceWith(asked, { tryTake });

    const result = await service.execute('user-1', { query: 'eu ai act' });

    expect(asked).toEqual(['EXA']);
    expect(tryTake).toHaveBeenCalledTimes(2);
    expect(result.providers.find((outcome) => outcome.name === 'google')).toMatchObject({
      status: 'SKIPPED',
      errorCode: 'PROVIDER_DAILY_CAP_REACHED',
    });
    expect(result.warnings).toContain('Provider google skipped: daily limit reached');
  });

  it('stops a paid vendor other than SerpAPI too, through the real counter', async () => {
    const asked: string[] = [];
    // Exa's day holds 5000 already; SerpAPI's holds none.
    const redis = {
      addToCounterBounded: async (key: string) => (key.includes(':EXA:') ? 5_001 : 1),
    };
    const service = serviceWith(asked, new SearchDailyBudgetService(redis as never));

    const result = await service.execute('user-1', { query: 'eu ai act' });

    expect(asked).toEqual(['SERPAPI']);
    expect(result.providers.find((outcome) => outcome.name === 'exa')).toMatchObject({
      status: 'SKIPPED',
      errorCode: 'PROVIDER_DAILY_CAP_REACHED',
    });
  });

  it('asks no paid row when there is no counter to take from', async () => {
    const asked: string[] = [];
    const service = serviceWith(asked);

    await expect(service.execute('user-1', { query: 'eu ai act' })).rejects.toMatchObject({
      code: 'SEARCH_FAILED',
    });
    expect(asked).toEqual([]);
  });
});
