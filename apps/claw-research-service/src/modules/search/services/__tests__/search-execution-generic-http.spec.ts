import { type Mock, vi } from 'vitest';
import type * as SharedUtilities from '@claw/shared-utilities';

import {
  SEARCH_BREAKER_FAILURE_THRESHOLD,
  SEARCH_BREAKER_QUOTA_COOLDOWN_MS,
} from '../../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { SearchProviderRunStatus } from '../../../../common/enums/search-provider-run-status.enum';
import { GenericHttpAdapter } from '../../adapters/generic-http.adapter';
import {
  contextOf,
  FAKE_KEY,
  jsonResponse,
  mappingOf,
} from '../../adapters/__tests__/support/generic-http.support';
import { SearchExecutionService } from '../search-execution.service';
import { SearchProviderHealthService } from '../search-provider-health.service';
import type { SearchAdapterFactory } from '../../adapters/search-adapter.factory';
import type { SearchProviderRepository } from '../../repositories/search-provider.repository';
import type { SearchRunRepository } from '../../repositories/search-run.repository';
import type { SearchProviderService } from '../search-provider.service';
import type { SearchAdapterContext } from '../../types/search.types';
import { UNLIMITED_DAILY_BUDGET } from './support/unlimited-daily-budget';

// The generic adapter reaches the network through the shared pinned client; here that is the spec's fetch.
vi.mock('@claw/shared-utilities', async (importOriginal) => {
  const actual = await importOriginal<typeof SharedUtilities>();
  return {
    ...actual,
    pinnedFetch: (input: string | URL, init?: RequestInit): Promise<Response> =>
      globalThis.fetch(input, init),
  };
});

const provider = (kind: SearchProviderKind, id: string, name: string): Record<string, unknown> => ({
  id,
  name,
  kind,
  enabled: true,
  status: 'ACTIVE',
  allowlistDomains: [],
  blocklistDomains: [],
  baseUrl: 'https://search.vendor.example',
  priority: 1,
  timeoutMs: 15_000,
});

describe('a custom (GENERIC_HTTP) provider that is out of credit, inside a search', () => {
  let fetchMock: Mock;
  let health: SearchProviderHealthService;
  let service: SearchExecutionService;
  let providers: Array<Record<string, unknown>>;
  const generic = new GenericHttpAdapter();
  const tavilyResult = {
    id: 't1',
    title: 'From the other provider',
    url: 'https://other.example/a',
    snippet: null,
    publishedAt: null,
    freshness: null,
    score: 0.9,
    providerKind: SearchProviderKind.TAVILY,
  };

  beforeEach(() => {
    fetchMock = vi.fn(() => Promise.resolve(jsonResponse({ error: 'no credit' }, { status: 402 })));
    global.fetch = fetchMock as unknown as typeof fetch;
    providers = [
      provider(SearchProviderKind.GENERIC_HTTP, 'custom-1', 'Custom vendor'),
      provider(SearchProviderKind.TAVILY, 'tavily-1', 'Tavily'),
    ];
    const adapterFactory = {
      getAdapter: (kind: SearchProviderKind) =>
        kind === SearchProviderKind.GENERIC_HTTP
          ? generic
          : {
              search: vi.fn(async () => ({ results: [tavilyResult], latencyMs: 1 })),
            },
    };
    const providerService = {
      buildContext: vi.fn(async (row: { kind: SearchProviderKind }) =>
        row.kind === SearchProviderKind.GENERIC_HTTP
          ? contextOf(mappingOf())
          : ({
              baseUrl: 'https://api.tavily.example',
              credentials: { apiKey: 'x' },
              publicConfig: {},
              timeoutMs: 5_000,
            } satisfies SearchAdapterContext),
      ),
    };
    health = new SearchProviderHealthService();
    service = new SearchExecutionService(
      {
        findById: vi.fn(),
        findEnabled: vi.fn(async () => providers),
      } as unknown as SearchProviderRepository,
      {
        create: vi.fn(async () => ({ id: 'run-1', userId: 'user-1', providerId: 'x' })),
        update: vi.fn(async () => ({})),
        findById: vi.fn(),
        listByUser: vi.fn(),
      } as unknown as SearchRunRepository,
      providerService as unknown as SearchProviderService,
      adapterFactory as unknown as SearchAdapterFactory,
      { reserve: vi.fn(async () => {}), settle: vi.fn(async () => {}) } as never,
      health,
      { read: vi.fn(async () => null), write: vi.fn(async () => {}) } as never,
      undefined,
      undefined,
      undefined,
      undefined,
      UNLIMITED_DAILY_BUDGET,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('the other provider still answers, the custom one is reported failed, and no key is in the answer', async () => {
    const result = await service.execute('user-1', { query: 'q' });

    expect(result.results.map((row) => row.url)).toEqual(['https://other.example/a']);
    expect(result.providers.find((p) => p.kind === SearchProviderKind.GENERIC_HTTP)).toMatchObject({
      status: SearchProviderRunStatus.FAILED,
    });
    expect((result.warnings ?? []).join(' ')).toContain(
      'Custom vendor failed: The server answered HTTP 402.',
    );
    expect(JSON.stringify(result)).not.toContain(FAKE_KEY);
  });

  it('is skipped on the long cool-down once its breaker opens, and the search keeps answering', async () => {
    for (let attempt = 0; attempt < SEARCH_BREAKER_FAILURE_THRESHOLD; attempt += 1) {
      await service.execute('user-1', { query: `q${String(attempt)}` });
    }
    const callsBefore = fetchMock.mock.calls.length;

    const result = await service.execute('user-1', { query: 'again' });

    expect(health.allow('custom-1')).toBe(false);
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
    expect(result.results).toHaveLength(1);
    // The cool-down is the long one a spent account gets, not the 30 seconds of a hiccup.
    vi.useFakeTimers();
    vi.advanceTimersByTime(SEARCH_BREAKER_QUOTA_COOLDOWN_MS - 1_000);
    expect(health.allow('custom-1')).toBe(false);
    vi.useRealTimers();
  });
});
