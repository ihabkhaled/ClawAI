import { describe, expect, it, vi } from 'vitest';

import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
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

describe('the SerpAPI daily cap', () => {
  it('leaves a SerpAPI row out, without calling it, once the day is spent', async () => {
    const asked: string[] = [];
    const tryTake = vi.fn(async () => false);
    const service = new SearchExecutionService(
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
      { tryTake } as never,
    );

    const result = await service.execute('user-1', { query: 'eu ai act' });

    expect(asked).toEqual(['EXA']);
    expect(tryTake).toHaveBeenCalledTimes(1);
    expect(result.providers.find((outcome) => outcome.name === 'google')).toMatchObject({
      status: 'SKIPPED',
      errorCode: 'PROVIDER_DAILY_CAP_REACHED',
    });
    expect(result.warnings).toContain('Provider google skipped: daily limit reached');
  });
});
