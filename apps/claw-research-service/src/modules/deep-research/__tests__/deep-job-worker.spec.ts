import { HttpStatus } from '@nestjs/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { ResearchJobStatus } from '../../../generated/prisma';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { planStateOf } from '../utilities/deep-job-plan-state.utility';
import { type DeepHarness, makeHarness, makeJob } from './deep-research-harness';

/**
 * Whole jobs through the real worker, slice, search, page and finalize managers.
 * The store keeps the repository's lease rules; search and fetch are fakes.
 */
describe('background research jobs', () => {
  let harness: DeepHarness;

  beforeEach(() => {
    harness = makeHarness();
  });

  const sentQueries = (): string[] =>
    harness.executeExpansion.mock.calls.map((call) => (call[1] as { query: string }).query);

  it('runs to its search cap, never past it, and writes a bundle on the research run', async () => {
    harness.store.add(makeJob({ maxQueries: 12, maxPages: 6 }));

    await harness.worker.processNext();

    const job = harness.store.job();
    expect(job.status).toBe(ResearchJobStatus.COMPLETED);
    expect(job.stopReason).toBe(DeepJobStopReason.QUERY_CAP);
    expect(harness.executeExpansion).toHaveBeenCalledTimes(12);
    expect(job.queriesUsed).toBe(12);
    expect(harness.fetchPage.mock.calls.length).toBeLessThanOrEqual(6);
    expect(job.pagesUsed).toBe(harness.fetchPage.mock.calls.length);
    expect(job.searchCalls).toBe(12);
    expect(job.pageFetches).toBe(harness.fetchPage.mock.calls.length);
    const bundle = harness.store.finals[0]?.bundle;
    expect(bundle?.workflow).toBe('SEARCH_THEN_FETCH');
    expect(bundle?.intent).toBe(job.topic);
    expect(bundle?.items.length).toBeGreaterThan(5);
    expect(bundle?.warnings[0]).toContain('ran 12 searches');
    expect(bundle?.stats?.queriesRun).toBe(12);
    expect(harness.persist).toHaveBeenCalledOnce();
  });

  it('asks every enabled deep research row, each page cached', async () => {
    harness.store.add(makeJob({ maxQueries: 7 }));

    await harness.worker.processNext();

    expect(harness.executeExpansion).toHaveBeenCalled();
    for (const call of harness.executeExpansion.mock.calls) {
      expect((call[2] as { id: string }).id).toBe('row-1');
      expect(call[3]).toBe(true);
    }
  });

  it('never asks the same query twice and derives follow-ups from shared title words', async () => {
    harness.store.add(makeJob({ maxQueries: 15 }));

    await harness.worker.processNext();

    const queries = sentQueries();
    expect(new Set(queries.map((query) => query.toLowerCase())).size).toBe(queries.length);
    expect(queries[0]).toBe('solar panel recycling in Europe');
    expect(queries).toContain('site:news.example solar panel recycling in Europe');
    expect(queries).toContain('solar panel recycling in Europe silicon');
  });

  it('opens each page at most once', async () => {
    harness.store.add(makeJob({ maxQueries: 20, maxPages: 15 }));

    await harness.worker.processNext();

    const urls = harness.fetchPage.mock.calls.map((call) => (call[1] as { url: string }).url);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it('resumes after a crash mid-slice without ever passing the caps', async () => {
    harness.store.add(makeJob({ maxQueries: 12, maxPages: 6 }));
    harness.store.failNextResultCheckpoint = true;

    await harness.worker.processNext();

    const crashed = harness.store.job();
    expect(crashed.status).toBe(ResearchJobStatus.RUNNING);
    // Charged before the calls: the queries of the lost slice stay charged.
    const lost = harness.executeExpansion.mock.calls.length;
    expect(lost).toBeGreaterThan(0);
    expect(crashed.queriesUsed).toBe(lost);
    expect(planStateOf(crashed.planState).inflight).toHaveLength(lost);
    expect(crashed.resumeCount).toBe(1);

    harness.store.jobs.set(crashed.id, { ...crashed, nextRunAt: new Date(0) });
    await harness.worker.processNext();

    const done = harness.store.job();
    expect(done.status).toBe(ResearchJobStatus.COMPLETED);
    expect(done.queriesUsed).toBe(12);
    // The lost ones are asked again and charged again: a crash only makes a job do less.
    expect(harness.executeExpansion).toHaveBeenCalledTimes(12);
    expect(done.resumeCount).toBe(0);
  });

  it('takes over a job whose worker stopped renewing its lease', async () => {
    harness.store.add(
      makeJob({
        status: ResearchJobStatus.RUNNING,
        leaseToken: 'dead-worker',
        leaseUntil: new Date(Date.now() - 1000),
        maxQueries: 5,
      }),
    );

    await expect(harness.worker.processNext()).resolves.toBe(true);

    expect(harness.store.job().status).toBe(ResearchJobStatus.COMPLETED);
  });

  it('leaves a job with a live lease alone', async () => {
    harness.store.add(
      makeJob({
        status: ResearchJobStatus.RUNNING,
        leaseToken: 'other',
        leaseUntil: new Date(Date.now() + 60_000),
      }),
    );

    await expect(harness.worker.processNext()).resolves.toBe(false);
    expect(harness.executeExpansion).not.toHaveBeenCalled();
  });

  it('keeps to the platform concurrency limit', async () => {
    harness.store.add(
      makeJob({
        id: 'busy',
        status: ResearchJobStatus.RUNNING,
        leaseToken: 'other',
        leaseUntil: new Date(Date.now() + 60_000),
      }),
    );
    harness.store.add(makeJob({ id: 'waiting' }));

    harness.state.settings.maxConcurrentJobs = 1;
    await expect(harness.worker.processNext()).resolves.toBe(false);
    harness.state.settings.maxConcurrentJobs = 2;
    await expect(harness.worker.processNext()).resolves.toBe(true);
  });

  it('ends a job after too many restarts and keeps what it found', async () => {
    harness.store.add(makeJob({ resumeCount: 6 }));

    await harness.worker.processNext();

    expect(harness.store.job().stopReason).toBe(DeepJobStopReason.TOO_MANY_RESTARTS);
    expect(harness.store.job().status).toBe(ResearchJobStatus.FAILED);
    expect(harness.executeExpansion).not.toHaveBeenCalled();
  });

  it('stops before the next search when cancelled, keeps the evidence and releases the lease', async () => {
    harness.store.add(makeJob({ maxQueries: 30 }));
    const answer = harness.executeExpansion.getMockImplementation();
    harness.executeExpansion.mockImplementation(async (...args: unknown[]) => {
      if (harness.executeExpansion.mock.calls.length === 7) {
        const job = harness.store.job();
        harness.store.jobs.set(job.id, { ...job, cancelRequested: true });
      }
      return answer?.(...(args as [string, { query: string }]));
    });

    await harness.worker.processNext();

    const job = harness.store.job();
    expect(job.status).toBe(ResearchJobStatus.CANCELLED);
    expect(job.stopReason).toBe(DeepJobStopReason.CANCELLED_BY_USER);
    expect(harness.executeExpansion).toHaveBeenCalledTimes(7);
    // The three queries of the slice that were never sent are given back.
    expect(job.queriesUsed).toBe(7);
    expect(job.leaseToken).toBeNull();
    expect(harness.store.finals[0]?.bundle?.items.length).toBeGreaterThan(0);
  });

  it('ends a cancelled job at once even when its slice then goes into provider back-off', async () => {
    harness.store.add(makeJob({ maxQueries: 30 }));
    harness.executeExpansion.mockImplementation(async () => {
      const job = harness.store.job();
      harness.store.jobs.set(job.id, { ...job, cancelRequested: true });
      throw new BusinessException(
        'research.search.execution_failed',
        ResearchErrorCode.SEARCH_FAILED,
        HttpStatus.BAD_GATEWAY,
        { providers: [{ errorCode: ResearchErrorCode.PROVIDER_RATE_LIMITED }] },
      );
    });

    await harness.worker.processNext();

    expect(harness.store.job().status).toBe(ResearchJobStatus.CANCELLED);
    expect(harness.store.job().stopReason).toBe(DeepJobStopReason.CANCELLED_BY_USER);
  });

  it('claims a cancelled job even while it is waiting out a back-off', async () => {
    harness.store.add(
      makeJob({ cancelRequested: true, nextRunAt: new Date(Date.now() + 600_000) }),
    );

    await expect(harness.worker.processNext()).resolves.toBe(true);

    expect(harness.store.job().status).toBe(ResearchJobStatus.CANCELLED);
  });

  it('writes nothing more once it loses the lease', async () => {
    harness.store.add(makeJob({ maxQueries: 30 }));
    const answer = harness.executeExpansion.getMockImplementation();
    harness.executeExpansion.mockImplementation(async (...args: unknown[]) => {
      const job = harness.store.job();
      harness.store.jobs.set(job.id, { ...job, leaseToken: 'someone-else' });
      return answer?.(...(args as [string, { query: string }]));
    });

    await harness.worker.processNext();

    expect(harness.executeExpansion).toHaveBeenCalledTimes(1);
    expect(harness.store.finals).toHaveLength(0);
    expect(harness.store.job().sourcesFound).toBe(0);
  });

  it("stops when the owner's search allowance runs out", async () => {
    harness.store.add(makeJob({ maxQueries: 30 }));
    harness.executeExpansion.mockRejectedValueOnce(
      new BusinessException(
        'errors.plan.featureDisabled',
        ResearchErrorCode.PLAN_FEATURE_DISABLED,
        HttpStatus.FORBIDDEN,
      ),
    );

    await harness.worker.processNext();

    expect(harness.store.job().stopReason).toBe(DeepJobStopReason.ALLOWANCE_USED);
    expect(harness.executeExpansion).toHaveBeenCalledTimes(1);
    expect(harness.store.job().status).toBe(ResearchJobStatus.FAILED);
    expect(harness.fetchPage).not.toHaveBeenCalled();
  });

  it('backs off when a provider says too many requests, instead of hammering it', async () => {
    harness.store.add(makeJob({ maxQueries: 30 }));
    harness.executeExpansion.mockRejectedValue(
      new BusinessException(
        'research.search.execution_failed',
        ResearchErrorCode.SEARCH_FAILED,
        HttpStatus.BAD_GATEWAY,
        { providers: [{ errorCode: ResearchErrorCode.PROVIDER_RATE_LIMITED }] },
      ),
    );

    await harness.worker.processNext();

    const job = harness.store.job();
    expect(harness.executeExpansion).toHaveBeenCalledTimes(1);
    expect(job.status).toBe(ResearchJobStatus.RUNNING);
    expect(job.leaseToken).toBeNull();
    expect(job.nextRunAt.getTime()).toBeGreaterThan(Date.now() + 20_000);
    expect(job.queriesUsed).toBe(1);
  });

  it('gives up on providers that keep failing', async () => {
    harness.store.add(makeJob({ maxQueries: 100, consecutiveFailures: 12 }));

    await harness.worker.processNext();

    expect(harness.store.job().stopReason).toBe(DeepJobStopReason.PROVIDERS_UNAVAILABLE);
  });

  it('says so when no free search provider exists', async () => {
    harness.store.add(makeJob());
    harness.state.engines = [];

    await harness.worker.processNext();

    expect(harness.store.job().stopReason).toBe(DeepJobStopReason.NO_SEARCH_PROVIDER);
    expect(harness.executeExpansion).not.toHaveBeenCalled();
  });

  it('ends when new searches stop finding new pages', async () => {
    harness.store.add(
      makeJob({
        maxQueries: 200,
        questions: Array.from({ length: 20 }, (_, index) => `question number ${String(index)}`),
      }),
    );
    harness.executeExpansion.mockResolvedValue({
      providers: [],
      results: [{ url: 'https://one.example/', title: 'One', snippet: 'x', providerKind: null }],
    });

    await harness.worker.processNext();

    expect(harness.store.job().stopReason).toBe(DeepJobStopReason.SATURATED);
    expect(harness.store.job().queriesUsed).toBeLessThan(30);
  });

  it('is stopped by the admin kill switch', async () => {
    harness.store.add(makeJob());
    harness.state.settings.enabled = false;

    await harness.worker.processNext();

    expect(harness.store.job().stopReason).toBe(DeepJobStopReason.FEATURE_SWITCHED_OFF);
    expect(harness.executeExpansion).not.toHaveBeenCalled();
  });

  it('keeps running an admitted job when the plan changes, because the hold was made at the start', async () => {
    harness.store.add(makeJob());
    harness.state.plans = [];
    harness.state.facts.researchAllowed = false;

    await harness.worker.processNext();

    expect(harness.store.job().stopReason).not.toBe(DeepJobStopReason.PLAN_NO_LONGER_ALLOWS);
    expect(harness.executeExpansion).toHaveBeenCalled();
  });

  it('waits, spending nothing, while the plan cannot be read', async () => {
    harness.store.add(makeJob());
    harness.state.facts.readable = false;

    await harness.worker.processNext();

    expect(harness.store.job().status).toBe(ResearchJobStatus.RUNNING);
    expect(harness.store.job().leaseToken).toBeNull();
    expect(harness.executeExpansion).not.toHaveBeenCalled();
  });

  it('never spends past its money cap at the estimated prices', async () => {
    harness.state.prices = {
      search: { OLLAMA_WEB: 100 },
      platformCall: 0,
      pageFetch: 50,
      pageExtract: 0,
    };
    harness.store.add(makeJob({ maxQueries: 100, maxPages: 40, maxCostMicroUsd: 3000n }));

    await harness.worker.processNext();

    const job = harness.store.job();
    expect(job.stopReason).toBe(DeepJobStopReason.COST_CAP);
    expect(Number(job.costMicroUsd)).toBeLessThanOrEqual(3000);
    expect(Number(job.costMicroUsd)).toBeGreaterThan(0);
  });

  it('stops at its time limit', async () => {
    harness.store.add(makeJob({ activeMs: 30 * 60_000 }));

    await harness.worker.processNext();

    expect(harness.store.job().stopReason).toBe(DeepJobStopReason.TIME_CAP);
  });

  it('gives its jobs back on a clean shutdown', async () => {
    harness.store.add(makeJob({ maxQueries: 100 }));
    const answer = harness.executeExpansion.getMockImplementation();
    harness.executeExpansion.mockImplementation(async (...args: unknown[]) => {
      if (harness.executeExpansion.mock.calls.length === 2) {
        await harness.worker.onModuleDestroy();
      }
      return answer?.(...(args as [string, { query: string }]));
    });

    await harness.worker.processNext();

    const job = harness.store.job();
    expect(job.leaseToken).toBeNull();
    expect(job.status).toBe(ResearchJobStatus.RUNNING);
    expect(harness.executeExpansion).toHaveBeenCalledTimes(2);
  });
});
