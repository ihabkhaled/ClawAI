/**
 * A deep research job books exactly the search requests it sends. Everything between the job's engine manager and
 * the wire is real (search execution, result cache, daily cap, usage lease, generic adapter, cost ledger); only the
 * vendor, Redis and the database are stand-ins. `vendor.requests` is the vendor's own count. Prices are made up.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as SharedUtilities from '@claw/shared-utilities';

import { GenericHttpAdapter } from '../../search/adapters/generic-http.adapter';
import {
  contextOf,
  jsonResponse,
  mappingOf,
  organic,
} from '../../search/adapters/__tests__/support/generic-http.support';
import { ResearchSpendService } from '../../governance/services/research-spend.service';
import { SearchExecutionService } from '../../search/services/search-execution.service';
import { SearchProviderHealthService } from '../../search/services/search-provider-health.service';
import { SearchResultCacheService } from '../../search/services/search-result-cache.service';
import { SearchDailyBudgetService } from '../../search/services/search-daily-budget.service';
import { DeepJobEnginesManager } from '../managers/deep-job-engines.manager';
import { readDeepDiscoveryTunables } from '../utilities/deep-discovery-tunables.utility';
import { enginesOf } from '../utilities/deep-job-engines.utility';
import type { SpendScope, UnitCosts } from '../../governance/types/research-governance.types';
import type { SearchAdapterContext, SearchRequest } from '../../search/types/search.types';
import type { SearchProvider } from '../../../generated/prisma';

const vendor = vi.hoisted(() => ({ requests: 0, status: 200 }));

vi.mock('@claw/shared-utilities', async (importOriginal) => {
  const actual = await importOriginal<typeof SharedUtilities>();
  return {
    ...actual,
    pinnedFetch: async (input: string | URL): Promise<Response> => {
      vendor.requests += 1;
      // Every request answers its own results, so no page looks like a repeat of the one before.
      const page = Number(new URL(String(input)).searchParams.get('page') ?? '1');
      return jsonResponse(
        { results: { organic: organic(20, (page - 1) * 20 + 1) } },
        { status: vendor.status },
      );
    },
  };
});

const ROW_PRICE = 600;
const SERPAPI_PRICE = 5_000;

const genericRow = (paging: Record<string, unknown>, over: Record<string, unknown> = {}) =>
  ({
    id: 'generic-1',
    name: 'Custom vendor',
    kind: 'GENERIC_HTTP',
    enabled: true,
    status: 'ACTIVE',
    allowlistDomains: [],
    blocklistDomains: [],
    baseUrl: 'https://search.vendor.example',
    timeoutMs: 5_000,
    costMicroUsdPerCall: ROW_PRICE,
    encryptedSecret: 'x',
    publicConfig: {
      mapping: mappingOf({
        paging: {
          perPage: 20,
          maxPages: 5,
          ...(paging['style'] === 'NONE' ? {} : { param: 'page' }),
          ...paging,
        },
      }),
    },
    ...over,
  }) as unknown as SearchProvider;

const serpApiRow = {
  id: 'serpapi-1',
  name: 'Capped engine',
  kind: 'SERPAPI',
  enabled: true,
  status: 'ACTIVE',
  allowlistDomains: [],
  blocklistDomains: [],
  timeoutMs: 5_000,
  costMicroUsdPerCall: SERPAPI_PRICE,
  encryptedSecret: 'x',
  publicConfig: {},
} as unknown as SearchProvider;

function build(kindPrices: Record<string, number> = {}, serpApiUsedToday = 0) {
  const prices = {
    search: kindPrices,
    platformCall: 0,
    pageFetch: 0,
    pageExtract: 0,
  } as unknown as UnitCosts;
  const stored = new Map<string, string>();
  let used = serpApiUsedToday;
  const database = { failWrites: false };
  const redis = {
    getBounded: async (key: string) => stored.get(key) ?? null,
    setBounded: async (key: string, value: string) => {
      stored.set(key, value);
    },
    addToCounterBounded: async (key: string) => {
      // Only SerpAPI's day can be spent here: the other paid rows of these cases always have room.
      if (!key.startsWith('research:serpapi:')) {
        return 1;
      }
      used += 1_000_000;
      return used;
    },
  };
  const spend = new ResearchSpendService(
    { current: async () => ({ settings: { unitCosts: prices }, plans: [] }) } as never,
    { addDirect: vi.fn(async () => {}) } as never,
  );
  const generic = new GenericHttpAdapter();
  const capped = {
    search: async (_request: SearchRequest, context: SearchAdapterContext) => {
      await context.onNetworkCall?.();
      vendor.requests += 1;
      return { results: [], latencyMs: 1 };
    },
  };
  const service = new SearchExecutionService(
    {} as never,
    {
      create: async () => ({ id: 'run-1', userId: 'u' }),
      update: async () => {
        if (database.failWrites) {
          database.failWrites = false;
          throw new Error('database is away');
        }
        return {};
      },
    } as never,
    {
      buildContext: async (row: SearchProvider) =>
        contextOf((row.publicConfig as { mapping?: Record<string, unknown> }).mapping),
    } as never,
    { getAdapter: (kind: string) => (kind === 'SERPAPI' ? capped : generic) } as never,
    { reserve: async () => null, settle: async () => {} } as never,
    new SearchProviderHealthService(),
    new SearchResultCacheService(redis as never),
    spend,
    undefined,
    undefined,
    undefined,
    new SearchDailyBudgetService(redis as never),
  );
  const manager = new DeepJobEnginesManager(service, undefined, spend);

  /** Runs the queries one after another inside one job ledger and says what was booked. */
  const run = async (
    row: SearchProvider,
    queries: readonly string[],
    pagesPerQuery: number,
    resultsPerPage = 20,
  ) => {
    const scope: SpendScope = { userId: 'u', tally: [], closed: false };
    await spend.runInScope(scope, async () => {
      for (const query of queries) {
        await manager.ask({
          userId: 'u',
          query,
          meta: undefined,
          weight: 1,
          engines: enginesOf([row], prices),
          tunables: { ...readDeepDiscoveryTunables(), pagesPerQuery, resultsPerPage },
          pausedUntil: new Map<string, number>(),
          now: () => 1000,
        });
      }
    });
    const totals = await spend.totalsFor(scope.tally);
    return { calls: totals.searchCalls, costMicroUsd: totals.costMicroUsd };
  };
  return { run, database };
}

beforeEach(() => {
  vendor.requests = 0;
  vendor.status = 200;
});

describe('DR-316: booked search calls equal the calls sent', () => {
  it.each(['NONE', 'PAGES_IN_ONE_CALL'])(
    'one query to a one-call engine (%s) is one request and one booking',
    async (style) => {
      const booked = await build().run(genericRow({ style }), ['q'], 3);

      expect(vendor.requests).toBe(1);
      expect(booked).toEqual({ calls: 1, costMicroUsd: ROW_PRICE });
    },
  );

  it('pages 1 to 3 are three requests and three bookings', async () => {
    const booked = await build().run(genericRow({ style: 'PAGE' }), ['q'], 3);

    expect(vendor.requests).toBe(3);
    expect(booked).toEqual({ calls: 3, costMicroUsd: 3 * ROW_PRICE });
  });

  it.each([
    ['the row price is the dearer', {}, ROW_PRICE],
    ['the kind price is the dearer', { GENERIC_HTTP: 1_000 }, 1_000],
  ])('a cached answer sends nothing and books nothing when %s', async (_name, kind, price) => {
    const job = build(kind);

    const first = await job.run(genericRow({ style: 'NONE' }), ['same'], 1);
    const second = await job.run(genericRow({ style: 'NONE' }), ['same'], 1);

    expect(vendor.requests).toBe(1);
    expect(first).toEqual({ calls: 1, costMicroUsd: price });
    expect(second).toEqual({ calls: 0, costMicroUsd: 0 });
  });

  it('books the dearer price once for every request a wide page needs', async () => {
    const booked = await build({ GENERIC_HTTP: 1_000 }).run(
      genericRow({ style: 'PAGE' }),
      ['q'],
      1,
      40,
    );

    expect(vendor.requests).toBe(2);
    expect(booked).toEqual({ calls: 2, costMicroUsd: 2_000 });
  });

  it('books nothing for a row whose daily cap is spent: no request left the service', async () => {
    const booked = await build({}, 1).run(serpApiRow, ['a', 'b', 'c'], 1);

    expect(vendor.requests).toBe(0);
    expect(booked).toEqual({ calls: 0, costMicroUsd: 0 });
  });

  it('books nothing for a row refused before it was sent', async () => {
    const broken = genericRow({ style: 'NONE' }, { publicConfig: { mapping: { version: 9 } } });

    const booked = await build().run(broken, ['q'], 1);

    expect(vendor.requests).toBe(0);
    expect(booked).toEqual({ calls: 0, costMicroUsd: 0 });
  });

  it('books the price of a request that was sent and failed: the vendor may still bill it', async () => {
    vendor.status = 500;

    const booked = await build().run(genericRow({ style: 'PAGE' }), ['q'], 3);

    expect(vendor.requests).toBe(1);
    expect(booked.costMicroUsd).toBe(ROW_PRICE);
  });

  it('books the price of an answer the service could not keep: it was sent all the same', async () => {
    const job = build();
    job.database.failWrites = true;

    const booked = await job.run(genericRow({ style: 'NONE' }), ['q'], 1);

    expect(vendor.requests).toBe(1);
    expect(booked.costMicroUsd).toBe(ROW_PRICE);
  });

  it('books nothing for a request the vendor turned away as too many', async () => {
    vendor.status = 429;

    const booked = await build().run(genericRow({ style: 'PAGE' }), ['q'], 3);

    expect(vendor.requests).toBe(1);
    expect(booked.costMicroUsd).toBe(0);
  });
});
