import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { GenericHttpFailure, GenericHttpSearchError } from '../../errors/generic-http-search.error';
import { SearchExecutionService } from '../search-execution.service';
import { SearchProviderCreditService } from '../search-provider-credit.service';
import { SearchProviderHealthService } from '../search-provider-health.service';
import type { SearchAdapterFactory } from '../../adapters/search-adapter.factory';
import type { SearchProviderRepository } from '../../repositories/search-provider.repository';
import type { SearchRunRepository } from '../../repositories/search-run.repository';
import type { SearchProviderService } from '../search-provider.service';
import { UNLIMITED_DAILY_BUDGET } from './support/unlimited-daily-budget';

const row = (over: Record<string, unknown>) => ({
  enabled: true,
  status: 'ACTIVE',
  allowlistDomains: [],
  blocklistDomains: [],
  baseUrl: 'https://vendor.example',
  timeoutMs: 5_000,
  priority: 1,
  archivedAt: null,
  creditExhaustedAt: null,
  costMicroUsdPerCall: null,
  vendor: null,
  ...over,
});

describe('a custom provider that is out of credit', () => {
  let findEnabled: Mock;
  let markCreditExhausted: Mock;
  let audit: { record: Mock };
  let record: Mock;
  let service: SearchExecutionService;

  const generic = row({
    id: 'g1',
    name: 'Serpent Google',
    kind: SearchProviderKind.GENERIC_HTTP,
    vendor: 'serpent',
    costMicroUsdPerCall: 600,
  });
  const exa = row({ id: 'e1', name: 'Exa', kind: SearchProviderKind.EXA, priority: 2 });

  beforeEach(() => {
    findEnabled = vi.fn(async () => [generic, exa]);
    markCreditExhausted = vi.fn(async () => true);
    audit = { record: vi.fn() };
    record = vi.fn();
    const providerRepository = { findById: vi.fn(), findEnabled, markCreditExhausted };
    const adapters = {
      getAdapter: (kind: string) => ({
        search: async (_request: unknown, context: { onNetworkCall?: () => Promise<void> }) => {
          await context.onNetworkCall?.();
          if (kind === 'GENERIC_HTTP') {
            throw new GenericHttpSearchError(
              GenericHttpFailure.OUT_OF_CREDIT,
              'Custom provider search failed: HTTP 402',
              402,
            );
          }
          return {
            results: [
              {
                id: 'x',
                title: 'Doc',
                url: 'https://exa.example/doc',
                snippet: null,
                publishedAt: null,
                freshness: null,
                score: 0.9,
                providerKind: 'EXA',
              },
            ],
            latencyMs: 1,
          };
        },
      }),
    };
    const credit = new SearchProviderCreditService(
      providerRepository as unknown as SearchProviderRepository,
      audit as never,
    );
    service = new SearchExecutionService(
      providerRepository as unknown as SearchProviderRepository,
      {
        create: vi.fn(async () => ({ id: 'run-1', userId: 'user-1' })),
        update: vi.fn(async () => ({})),
      } as unknown as SearchRunRepository,
      {
        buildContext: vi.fn(async () => ({
          baseUrl: 'https://vendor.example',
          credentials: { apiKey: 'k' },
          publicConfig: {},
          timeoutMs: 5_000,
        })),
      } as unknown as SearchProviderService,
      adapters as unknown as SearchAdapterFactory,
      { reserve: vi.fn(async () => {}), settle: vi.fn(async () => {}) } as never,
      new SearchProviderHealthService(),
      { read: vi.fn(async () => null), write: vi.fn(async () => {}) } as never,
      { record } as never,
      undefined,
      undefined,
      credit,
      UNLIMITED_DAILY_BUDGET,
    );
  });

  it('is marked, reported once, and the other providers still answer', async () => {
    const result = await service.execute('user-1', { query: 'eu ai act' });
    await Promise.resolve();

    expect(result.results.map((hit) => hit.url)).toEqual(['https://exa.example/doc']);
    expect(markCreditExhausted).toHaveBeenCalledTimes(1);
    expect(markCreditExhausted).toHaveBeenCalledWith('g1', expect.any(Date));
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record.mock.calls[0]?.[0]).toBe('search_provider.credit_exhausted');
  });

  it('is not marked twice when another call lost the race to set the mark', async () => {
    markCreditExhausted.mockResolvedValue(false);

    await service.execute('user-1', { query: 'eu ai act' });
    await Promise.resolve();

    expect(audit.record).not.toHaveBeenCalled();
  });
});
