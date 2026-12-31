import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import type * as SharedUtilities from '@claw/shared-utilities';

import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { runWithPaidRequestGate } from '../../../../common/utilities/paid-request-scope.utility';
import {
  contextOf,
  jsonResponse,
  mappingOf,
} from '../../adapters/__tests__/support/generic-http.support';
import { GenericHttpAdapter } from '../../adapters/generic-http.adapter';
import { SearchDailyBudgetService } from '../search-daily-budget.service';
import { SearchExecutionService } from '../search-execution.service';
import { SearchProviderHealthService } from '../search-provider-health.service';
import type { GenericHttpMapping } from '../../schemas/generic-http-mapping.schema';
import type { SearchExecutionResult } from '../../types/search-execution-result.types';

// The generic adapter reaches the network through the shared pinned client; here that is the spec's fetch.
vi.mock('@claw/shared-utilities', async (importOriginal) => {
  const actual = await importOriginal<typeof SharedUtilities>();
  return {
    ...actual,
    pinnedFetch: (input: string | URL, init?: RequestInit): Promise<Response> =>
      globalThis.fetch(input, init),
  };
});

type Paging = GenericHttpMapping['paging'];

const IN_ONE_CALL: Paging = {
  style: 'PAGES_IN_ONE_CALL',
  param: 'pages',
  perPage: 10,
  maxPages: 3,
};
const PER_PAGE: Paging = { style: 'PAGE', param: 'page', perPage: 10, maxPages: 3 };

describe('a custom provider that bills every page of a search', () => {
  let fetchMock: Mock;
  let reserve: Mock;
  let recordSpend: Mock;
  let used: number;

  beforeEach(() => {
    let sent = 0;
    // Ten new results per page, so an adapter that asks page by page goes on to the next.
    fetchMock = vi.fn(async () => {
      sent += 1;
      return jsonResponse({
        results: {
          organic: Array.from({ length: 10 }, (_unused, index) => ({
            title: `r${String(index)}`,
            url: `https://site.example/${String(sent)}/${String(index)}`,
            snippet: 's',
          })),
        },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    reserve = vi.fn(async () => 'unit');
    recordSpend = vi.fn();
    used = 0;
  });

  afterEach(() => vi.unstubAllGlobals());

  const search = (paging: Paging): Promise<SearchExecutionResult> => {
    const mapping = { ...mappingOf(), paging };
    const row = {
      id: 'custom-1',
      name: 'Custom vendor',
      kind: SearchProviderKind.GENERIC_HTTP,
      enabled: true,
      status: 'ACTIVE',
      publicConfig: { mapping },
      allowlistDomains: [],
      blocklistDomains: [],
      baseUrl: 'https://search.vendor.example',
      timeoutMs: 5_000,
      priority: 1,
      vendor: 'acme',
      costMicroUsdPerCall: 100,
    };
    const redis = {
      addToCounterBounded: async (_key: string, delta: number) => (used += delta),
    };
    const service = new SearchExecutionService(
      { findEnabled: vi.fn(async () => [row]) } as never,
      {
        create: vi.fn(async () => ({ id: 'run-1', userId: 'user-1', providerId: 'custom-1' })),
        update: vi.fn(async () => ({})),
      } as never,
      { buildContext: vi.fn(async () => contextOf(mapping)) } as never,
      { getAdapter: () => new GenericHttpAdapter() } as never,
      { reserve, settle: vi.fn(async () => {}) } as never,
      new SearchProviderHealthService(),
      { read: vi.fn(async () => null), write: vi.fn(async () => {}) } as never,
      { record: recordSpend } as never,
      undefined,
      undefined,
      undefined,
      new SearchDailyBudgetService(redis as never),
    );
    return service.execute('user-1', { query: 'q', maxResults: 30 });
  };

  it.each([
    ['several pages in one request', IN_ONE_CALL, 1],
    ['one request per page', PER_PAGE, 3],
  ])('holds, books and caps 3 calls for %s', async (_name, paging, requests) => {
    const result = await search(paging);

    expect(fetchMock).toHaveBeenCalledTimes(requests);
    expect(reserve).toHaveBeenCalledTimes(3);
    expect(recordSpend.mock.calls[0]?.[2]).toBe(3);
    expect(result.searchRequestCount).toBe(3);
    expect(used).toBe(3);
  });

  it('sends nothing when the day cannot hold every page of the one request', async () => {
    used = 4_998;

    await expect(search(IN_ONE_CALL)).rejects.toMatchObject({ code: 'SEARCH_FAILED' });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(used).toBe(4_998);
  });

  it('keeps the pages already read when the day ends between two pages', async () => {
    used = 4_999;

    const result = await search(PER_PAGE);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.results).toHaveLength(10);
    expect(result.searchRequestCount).toBe(1);
    expect((result.warnings ?? []).join(' ')).toContain('daily limit reached');
    expect(used).toBe(5_000);
  });

  it('gives every ticket back when a budget refuses one of the pages', async () => {
    const notSent = vi.fn(async () => {});
    const sent = vi.fn();
    const open = vi
      .fn()
      .mockResolvedValueOnce({ sent, notSent })
      .mockResolvedValueOnce({ sent, notSent })
      .mockRejectedValueOnce(new Error('job budget spent'));

    await expect(
      runWithPaidRequestGate({ open, unpaid: vi.fn() }, () => search(IN_ONE_CALL)),
    ).rejects.toMatchObject({ code: 'SEARCH_FAILED' });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(notSent).toHaveBeenCalledTimes(2);
    expect(sent).not.toHaveBeenCalled();
  });
});
