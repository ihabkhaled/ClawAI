import { describe, expect, it, type Mock, vi } from 'vitest';

import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { FetchStrategyKind } from '../../../generated/prisma';
import { NO_UNIT_COSTS } from '../../governance/constants/research-governance.constants';
import { DeepJobReadFailure } from '../enums/deep-job-read-failure.enum';
import { DeepJobPagesManager } from '../managers/deep-job-pages.manager';
import { readDeepDiscoveryTunables } from '../utilities/deep-discovery-tunables.utility';
import { deepJobBoundsOf } from '../utilities/deep-job-bounds.utility';
import { ResearchSpendKind } from '../../governance/enums/research-spend-kind.enum';
import { DeepWorkerFetchGate } from '../services/deep-worker-fetch-gate.service';
import { DEFAULT_DEEP_WORKER_LIMITS } from '../utilities/deep-worker-limits.utility';
import { makeJob } from './deep-research-harness';
import type {
  DeepJobCheckpoint,
  DeepJobSliceContext,
  DeepWorkerLimits,
} from '../types/deep-research.types';

const SOURCES = Array.from({ length: 6 }, (_, index) => ({
  id: `s${String(index)}`,
  url: `https://site${String(index)}.example/page`,
  canonicalKey: `k${String(index)}`,
  host: `site${String(index)}.example`,
  title: 'Page',
  score: 1 - index / 10,
  fetchTried: false,
  rankPage: 1,
  rankPosition: index + 1,
  language: null,
  sourceType: 'OTHER' as const,
}));

const TUNABLES = readDeepDiscoveryTunables();

function build(limits: Partial<DeepWorkerLimits>) {
  const fetchPage = vi.fn(async (_user: string, request: { url: string }) => ({
    url: request.url,
    title: 'Page',
    content: 'body text',
    contentType: 'text/html',
    status: 200,
  }));
  const job = makeJob({ maxPages: 20 });
  const tried = new Set<string>();
  const heartbeat = vi.fn(async () => ({ cancelRequested: false, finishing: false }));
  const checkpoint = vi.fn(async (input: { triedSourceIds?: string[] }) => {
    for (const id of input.triedSourceIds ?? []) {
      tried.add(id);
    }
    return job;
  });
  const manager = new DeepJobPagesManager(
    { fetchPage } as never,
    {
      checkpoint,
      heartbeat,
    } as never,
    {
      briefs: async () =>
        SOURCES.map((source) => ({ ...source, fetchTried: tried.has(source.id) })),
      readTotals: async () => ({ hosts: new Map(), types: new Map(), languages: new Map() }),
    } as never,
    { runInScope: (_scope: unknown, work: () => unknown) => work() } as never,
    new DeepWorkerFetchGate(),
  );
  const context: DeepJobSliceContext = {
    job,
    leaseToken: 't',
    settings: { searchIntervalMs: 0 } as never,
    limits: { ...DEFAULT_DEEP_WORKER_LIMITS, ...limits },
    prices: NO_UNIT_COSTS,
    startedAt: Date.now(),
  };
  const input = { tunables: TUNABLES, bounds: deepJobBoundsOf(job, TUNABLES), draining: false };
  return { manager, fetchPage, context, input, heartbeat, checkpoint };
}

const excludedOf = (call: unknown[]): readonly FetchStrategyKind[] =>
  (call[3] as { excludeKinds: FetchStrategyKind[] }).excludeKinds;

describe('the page phase under the worker limits', () => {
  it('lets a quarter of the pages try the headless browser at the default share (25)', async () => {
    const { manager, fetchPage, context, input } = build({});

    await manager.run(context, input);

    const asked = fetchPage.mock.calls.length;
    const allowed = fetchPage.mock.calls.filter((call) => excludedOf(call).length === 0).length;
    expect(asked).toBeGreaterThan(0);
    expect(allowed).toBe(Math.ceil(asked / 4));
  });

  it('lets every page try the headless browser at share 100', async () => {
    const { manager, fetchPage, context, input } = build({ headlessPageSharePercent: 100 });

    await manager.run(context, input);

    expect(fetchPage.mock.calls.length).toBeGreaterThan(0);
    for (const call of fetchPage.mock.calls) {
      expect(excludedOf(call)).toEqual([]);
    }
  });

  it('never lets a page try the headless browser at share 0', async () => {
    const { manager, fetchPage, context, input } = build({ headlessPageSharePercent: 0 });

    await manager.run(context, input);

    expect(fetchPage.mock.calls.length).toBeGreaterThan(0);
    for (const call of fetchPage.mock.calls) {
      expect(excludedOf(call)).toContain(FetchStrategyKind.HEADLESS_BROWSER);
    }
  });

  it('keeps the headless browser to its share of the slice', async () => {
    const { manager, fetchPage, context, input } = build({ headlessPageSharePercent: 50 });

    await manager.run(context, input);

    const asked = fetchPage.mock.calls.length;
    const allowed = fetchPage.mock.calls.filter((call) => excludedOf(call).length === 0).length;
    expect(allowed).toBe(Math.ceil(asked / 2));
  });

  it.each([
    ['cancels', { cancelRequested: true, finishing: false }],
    ['finishes', { cancelRequested: false, finishing: true }],
  ])(
    'starts no further page once the owner %s, and gives those places back',
    async (_how, held) => {
      const { manager, fetchPage, context, input, heartbeat, checkpoint } = build({
        fetchesTotal: 1,
        fetchesPerJob: 6,
      });
      heartbeat
        .mockResolvedValueOnce({ cancelRequested: false, finishing: false })
        .mockResolvedValue(held);

      await manager.run(context, input);

      expect(fetchPage).toHaveBeenCalledTimes(1);
      const [charge, record] = checkpoint.mock.calls.map(([call]) => call as DeepJobCheckpoint);
      const unread = (charge?.add?.pagesUsed ?? 0) - 1;
      expect(unread).toBeGreaterThan(0);
      expect(record?.add).toMatchObject({ pagesRead: 1, pagesUsed: -unread });
      expect(record?.untriedSourceIds).toHaveLength(unread);
      expect(checkpoint).toHaveBeenCalledTimes(2);
    },
  );

  it('reads one page at a time when the total says one', async () => {
    const { manager, fetchPage, context, input } = build({ fetchesTotal: 1, fetchesPerJob: 6 });
    let open = 0;
    let peak = 0;
    fetchPage.mockImplementation(async (_user: string, request: { url: string }) => {
      open += 1;
      peak = Math.max(peak, open);
      await new Promise((resolve) => setTimeout(resolve, 3));
      open -= 1;
      return {
        url: request.url,
        title: 'Page',
        content: 'body',
        contentType: 'text/html',
        status: 200,
      };
    });

    await manager.run(context, input);

    expect(peak).toBe(1);
  });

  const BOOKED_PER_PAGE = 1000;

  /** A build whose checkpoint writes are kept and whose every fetch books one paid page. */
  function watched(limits: Partial<DeepWorkerLimits>) {
    const built = build(limits);
    const writes: DeepJobCheckpoint[] = [];
    const scopes: Array<{ tally: unknown[] }> = [];
    const inner = built.manager as unknown as {
      jobs: { checkpoint: Mock<(write: DeepJobCheckpoint) => Promise<unknown>> };
      spend: { runInScope: (scope: { tally: unknown[] }, work: () => unknown) => unknown };
    };
    inner.jobs.checkpoint.mockImplementation((write) => {
      writes.push(write);
      return Promise.resolve(built.context.job);
    });
    inner.spend.runInScope = (scope, work) => {
      scopes.push(scope);
      return work();
    };
    const book = (): void => {
      scopes.at(0)?.tally.push({
        kind: ResearchSpendKind.FETCH,
        units: 1,
        providerKind: null,
        costMicroUsd: BOOKED_PER_PAGE,
      });
    };
    const booked = (): number =>
      writes.reduce((sum, write) => sum + Number(write.add.costMicroUsd ?? 0), 0);
    return { ...built, writes, book, booked };
  }

  it.each([
    ['the worker-wide gate, held by other reads', { fetchesTotal: 1, fetchesPerJob: 6 }],
    ['its own slice, still busy with earlier pages', { fetchesTotal: 6, fetchesPerJob: 1 }],
  ])('a page still waiting for %s is put back, not failed, and costs nothing', async (_, gates) => {
    const { manager, fetchPage, context, input, writes, book, booked } = watched({
      ...gates,
      pagesPhaseMs: 30,
    });
    fetchPage.mockImplementation(async (_user: string, request: { url: string }) => {
      book();
      await new Promise((resolve) => setTimeout(resolve, 80));
      return {
        url: request.url,
        title: 'Page',
        content: 'body',
        contentType: 'text/html',
        status: 200,
      };
    });

    await manager.run(context, input);
    // Whatever was still waiting in the queue must not start a fetch after its phase ended.
    await new Promise((resolve) => setTimeout(resolve, 120));

    const wave =
      writes.find((write) => (write.triedSourceIds?.length ?? 0) > 0)?.triedSourceIds ?? [];
    const result = writes.find((write) => write.untriedSourceIds !== undefined);
    expect(wave.length).toBeGreaterThan(1);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(result?.failedPages).toEqual([
      { id: expect.any(String), failureCode: DeepJobReadFailure.TIMEOUT },
    ]);
    expect(result?.untriedSourceIds).toHaveLength(wave.length - 1);
    expect(result?.add).toMatchObject({
      pagesUsed: -(wave.length - 1),
      pagesAttempted: -(wave.length - 1),
    });
    expect(booked()).toBe(BOOKED_PER_PAGE);
  });

  it('lets a fetch that started inside the phase finish, and keeps its page', async () => {
    const { manager, fetchPage, context, input, writes, book, booked } = watched({
      fetchesTotal: 1,
      fetchesPerJob: 1,
      pagesPhaseMs: 60,
    });
    fetchPage.mockImplementation(async (_user: string, request: { url: string }) => {
      book();
      await new Promise((resolve) => setTimeout(resolve, 90));
      return {
        url: request.url,
        title: 'Page',
        content: 'body',
        contentType: 'text/html',
        status: 200,
      };
    });

    await manager.run(context, input);

    const result = writes.find((write) => write.untriedSourceIds !== undefined);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(result?.readPages).toHaveLength(1);
    expect(result?.failedPages).toEqual([]);
    expect(booked()).toBe(BOOKED_PER_PAGE);
  });

  it('never fetches again after the phase ended, so no page is paid for and thrown away', async () => {
    const { manager, fetchPage, context, input, book, booked } = watched({
      fetchesTotal: 1,
      fetchesPerJob: 1,
      pagesPhaseMs: 30,
    });
    fetchPage.mockImplementation(async () => {
      book();
      await new Promise((resolve) => setTimeout(resolve, 60));
      throw new BusinessException('slow site', ResearchErrorCode.FETCH_TIMEOUT);
    });
    const retrying = { ...input, tunables: { ...input.tunables, readRetryBackoffMs: 0 } };

    await manager.run(context, retrying);
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(input.tunables.readRetries).toBeGreaterThan(0);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(booked()).toBe(BOOKED_PER_PAGE);
  });

  it('stops opening pages once the money cap is reached, within one page of it', async () => {
    const PAGE_COST = 1000;
    const CAP = 4500;
    const sources = Array.from({ length: 40 }, (_, index) => ({
      ...SOURCES[0],
      id: `m${String(index)}`,
      url: `https://money${String(index)}.example/page`,
      canonicalKey: `mk${String(index)}`,
      host: `money${String(index)}.example`,
    }));
    const job = makeJob({ maxPages: 60, maxCostMicroUsd: BigInt(CAP) });
    const scopes: Array<{ tally: unknown[] }> = [];
    const fetchPage = vi.fn(async (_user: string, request: { url: string }) => {
      scopes.at(0)?.tally.push({
        kind: ResearchSpendKind.FETCH,
        units: 1,
        providerKind: null,
        costMicroUsd: PAGE_COST,
      });
      return {
        url: request.url,
        title: 'Page',
        content: 'body',
        contentType: 'text/html',
        status: 200,
      };
    });
    const manager = new DeepJobPagesManager(
      { fetchPage } as never,
      {
        checkpoint: vi.fn(async () => job),
        heartbeat: async () => ({ cancelRequested: false, finishing: false }),
      } as never,
      {
        briefs: async () => sources,
        readTotals: async () => ({ hosts: new Map(), types: new Map(), languages: new Map() }),
      } as never,
      {
        runInScope: (scope: { tally: unknown[] }, work: () => unknown) => {
          scopes.push(scope);
          return work();
        },
      } as never,
      new DeepWorkerFetchGate(),
    );
    const context: DeepJobSliceContext = {
      job,
      leaseToken: 't',
      settings: { searchIntervalMs: 0 } as never,
      limits: { ...DEFAULT_DEEP_WORKER_LIMITS, fetchesPerJob: 1, fetchesTotal: 1 },
      prices: NO_UNIT_COSTS,
      startedAt: Date.now(),
    };
    const input = { tunables: TUNABLES, bounds: deepJobBoundsOf(job, TUNABLES), draining: true };

    await manager.run(context, input);

    expect(fetchPage.mock.calls.length * PAGE_COST).toBeLessThanOrEqual(CAP + PAGE_COST);
    expect(fetchPage.mock.calls.length).toBeGreaterThan(1);
  });
});
