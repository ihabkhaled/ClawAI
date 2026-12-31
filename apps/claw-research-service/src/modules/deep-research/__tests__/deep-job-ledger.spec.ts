/**
 * Every paid call of a ledger job is held before it is sent and ended once. The pipeline between the job's engine
 * manager and the wire is real (search execution, usage lease, generic adapter, cost ledger); the vendor and the
 * charge rows are stand-ins (the rows' own rules are in deep-job-ledger.postgres.spec.ts). Prices are made up.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchSpendService } from '../../governance/services/research-spend.service';
import {
  GenericHttpFailure,
  genericStatusError,
} from '../../search/errors/generic-http-search.error';
import { SearchExecutionService } from '../../search/services/search-execution.service';
import { SearchProviderHealthService } from '../../search/services/search-provider-health.service';
import { SearchResultCacheService } from '../../search/services/search-result-cache.service';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { DeepJobEnginesManager } from '../managers/deep-job-engines.manager';
import { DeepJobLedgerService } from '../services/deep-job-ledger.service';
import { readDeepDiscoveryTunables } from '../utilities/deep-discovery-tunables.utility';
import { enginesOf } from '../utilities/deep-job-engines.utility';
import type { SpendScope, UnitCosts } from '../../governance/types/research-governance.types';
import type { SearchAdapterContext, SearchRequest } from '../../search/types/search.types';
import type { SearchProvider } from '../../../generated/prisma';
import { UNLIMITED_DAILY_BUDGET } from '../../search/services/__tests__/support/unlimited-daily-budget';

const PRICE = 600;

/** What the stand-in vendor does with each request of one call, in order. */
type Reply = 'ok' | 'too-many' | 'broken' | 'lost';

const row = (over: Record<string, unknown> = {}): SearchProvider =>
  ({
    id: 'row-1',
    name: 'Custom vendor',
    kind: 'GENERIC_HTTP',
    enabled: true,
    status: 'ACTIVE',
    allowlistDomains: [],
    blocklistDomains: [],
    timeoutMs: 5_000,
    costMicroUsdPerCall: PRICE,
    encryptedSecret: 'x',
    publicConfig: {},
    ...over,
  }) as unknown as SearchProvider;

function fakeRows() {
  const rows = new Map<string, string>();
  const state = { room: Number.POSITIVE_INFINITY, failBooking: false, booked: 0 };
  const move = async (id: string, to: string): Promise<boolean> => {
    if (state.failBooking) throw new Error('database is away');
    rows.set(id, to);
    return true;
  };
  const repository = {
    hold: vi.fn(async (input: { operationId: string; maxMicroUsd: number }) => {
      const current = rows.get(input.operationId);
      if (current !== undefined && current !== 'RELEASED') return DeepJobHoldResult.REPEAT;
      if (state.room < input.maxMicroUsd) return DeepJobHoldResult.NO_ROOM;
      state.room -= input.maxMicroUsd;
      rows.set(input.operationId, 'HELD');
      return DeepJobHoldResult.HELD;
    }),
    settle: async (_job: string, id: string, cost: number) => {
      const moved = await move(id, 'SETTLED');
      state.booked += cost;
      return moved;
    },
    release: (_job: string, id: string) => move(id, 'RELEASED'),
    unknown: (_job: string, id: string) => move(id, 'UNKNOWN'),
  };
  return { rows, state, repository };
}

function build(replies: Reply[]) {
  const prices = {
    search: {},
    platformCall: 0,
    pageFetch: 0,
    pageExtract: 0,
  } as unknown as UnitCosts;
  const wire = { requests: 0 };
  const stored = new Map<string, string>();
  const spend = new ResearchSpendService(
    { current: async () => ({ settings: { unitCosts: prices }, plans: [] }) } as never,
    { addDirect: vi.fn(async () => {}) } as never,
  );
  // An adapter that needs one request per reply for its one page.
  const adapter = {
    search: async (_request: SearchRequest, context: SearchAdapterContext) => {
      for (const reply of replies) {
        await context.onNetworkCall?.();
        wire.requests += 1;
        if (reply === 'too-many') {
          throw genericStatusError(GenericHttpFailure.RATE_LIMITED, 429);
        }
        // The adapter goes on with what it has: this one request brought nothing.
        if (reply === 'lost') context.onNetworkCallUnpaid?.();
        if (reply === 'broken') {
          throw Object.assign(new Error('broken'), { status: 500 });
        }
      }
      return { results: [], latencyMs: 1 };
    },
  };
  const service = new SearchExecutionService(
    {} as never,
    { create: async () => ({ id: 'run-1', userId: 'u' }), update: async () => ({}) } as never,
    {
      buildContext: async () => ({ credentials: {}, publicConfig: {}, timeoutMs: 5_000 }),
    } as never,
    { getAdapter: () => adapter } as never,
    { reserve: async () => null, settle: async () => {} } as never,
    new SearchProviderHealthService(),
    new SearchResultCacheService({
      getBounded: async (key: string) => stored.get(key) ?? null,
      setBounded: async (key: string, value: string) => void stored.set(key, value),
    } as never),
    spend,
    undefined,
    undefined,
    undefined,
    UNLIMITED_DAILY_BUDGET,
  );
  const fake = fakeRows();
  const manager = new DeepJobEnginesManager(
    service,
    undefined,
    spend,
    new DeepJobLedgerService(fake.repository as never),
  );
  const ask = async (engine: SearchProvider, withLedger = true) => {
    const scope: SpendScope = { userId: 'u', tally: [], closed: false };
    const answer = await spend.runInScope(scope, () =>
      manager.ask({
        userId: 'u',
        query: 'q',
        meta: undefined,
        weight: 1,
        engines: enginesOf([engine], prices),
        tunables: { ...readDeepDiscoveryTunables(), pagesPerQuery: 1, resultsPerPage: 20 },
        pausedUntil: new Map<string, number>(),
        now: () => 1000,
        ...(withLedger
          ? { ledger: { id: 'job', leaseToken: 'lease', pricePolicyVersion: 2 } }
          : {}),
      }),
    );
    const totals = await spend.totalsFor(scope.tally);
    return { answer, tallied: totals.costMicroUsd, calls: totals.searchCalls };
  };
  return { ask, wire, ...fake };
}

const statuses = (rows: Map<string, string>): string[] => [...rows.values()];

beforeEach(() => vi.clearAllMocks());

describe('a ledger job holds every search request before it is sent', () => {
  it('settles each request of an answered call and keeps the money out of the slice tally', async () => {
    const job = build(['ok', 'ok']);

    const result = await job.ask(row());

    expect(statuses(job.rows)).toEqual(['SETTLED', 'SETTLED']);
    expect(job.state.booked).toBe(2 * PRICE);
    expect(result).toMatchObject({ tallied: 0, calls: 2 });
  });

  it.each<[string, Reply[], string[]]>([
    ['a later request', ['ok', 'lost'], ['SETTLED', 'UNKNOWN']],
    ['the first of three', ['lost', 'ok', 'ok'], ['UNKNOWN', 'SETTLED', 'SETTLED']],
    ['two in a row', ['ok', 'lost', 'lost'], ['SETTLED', 'UNKNOWN', 'UNKNOWN']],
  ])(
    'of an answered call, never books %s that failed to the owner',
    async (_name, replies, ends) => {
      const job = build(replies);

      await job.ask(row());

      expect(statuses(job.rows).sort()).toEqual([...ends].sort());
      expect(job.state.booked).toBe(ends.filter((end) => end === 'SETTLED').length * PRICE);
    },
  );

  it('releases the request turned away as too many and keeps the ones sent before it', async () => {
    const job = build(['ok', 'too-many']);

    const result = await job.ask(row());

    expect(statuses(job.rows)).toEqual(['UNKNOWN', 'RELEASED']);
    expect(job.state.booked).toBe(0);
    expect(result.tallied).toBe(0);
  });

  it('leaves a failed call unknown, and never sends the same call again', async () => {
    const job = build(['broken']);

    await job.ask(row());
    const again = await job.ask(row());

    expect(statuses(job.rows)).toEqual(['UNKNOWN']);
    expect(job.wire.requests).toBe(1);
    expect(again.answer).toMatchObject({
      answered: 0,
      moneyRefused: false,
      allowanceRefused: false,
    });
  });

  it('sends nothing the cap has no room for, and says the money is spent', async () => {
    const job = build(['ok']);
    job.state.room = PRICE - 1;

    const result = await job.ask(row());

    expect(job.wire.requests).toBe(0);
    expect(result.answer).toMatchObject({ moneyRefused: true, allowanceRefused: false });
    expect(result.tallied).toBe(0);
  });

  it('sends only the requests the cap has room for', async () => {
    const job = build(['ok', 'ok']);
    job.state.room = PRICE;

    await job.ask(row());

    expect(job.wire.requests).toBe(1);
    expect(statuses(job.rows)).toEqual(['UNKNOWN']);
  });

  it('keeps the result and the hold when the booking fails', async () => {
    const job = build(['ok']);
    job.state.failBooking = true;

    const result = await job.ask(row());

    expect(statuses(job.rows)).toEqual(['HELD']);
    expect(result.answer.answered).toBe(1);
    expect(result.tallied).toBe(0);
  });

  it('never asks a row nobody priced, and holds nothing for a free one', async () => {
    const unpriced = build(['ok']);
    const free = build(['ok']);

    await unpriced.ask(row({ costMicroUsdPerCall: null }));
    await free.ask(row({ costMicroUsdPerCall: null, kind: 'SEARXNG' }));

    expect(unpriced.wire.requests).toBe(0);
    expect(free.wire.requests).toBe(1);
    expect(free.repository.hold).not.toHaveBeenCalled();
  });
});

describe('a job without a ledger', () => {
  it('books the request sent before the one turned away as too many', async () => {
    const job = build(['ok', 'too-many']);

    const result = await job.ask(row(), false);

    expect(job.wire.requests).toBe(2);
    expect(result.tallied).toBe(PRICE);
    expect(job.repository.hold).not.toHaveBeenCalled();
  });
});
