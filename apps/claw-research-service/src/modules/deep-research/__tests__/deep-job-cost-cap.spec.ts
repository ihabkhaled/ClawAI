import { beforeEach, describe, expect, it } from 'vitest';

import { ResearchJobStatus } from '../../../generated/prisma';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { endStatusOf } from '../utilities/deep-job-coverage.utility';
import { type DeepHarness, makeHarness, makeJob } from './deep-research-harness';

/**
 * ADR-311 (owner, 2026-12-18): a job stops at its money cap and still writes the report from what it found. Reaching
 * the cap is the job's normal end, never a failure, and the money it booked never passes the cap.
 */
describe('a job that reaches its money cap', () => {
  let harness: DeepHarness;

  beforeEach(() => {
    harness = makeHarness();
    harness.state.prices = {
      search: { OLLAMA_WEB: 100 },
      platformCall: 0,
      pageFetch: 50,
      pageExtract: 0,
    };
  });

  it('ends COMPLETED with its sources kept, not FAILED, and never books more than the cap', async () => {
    harness.store.add(makeJob({ maxQueries: 100, maxPages: 40, maxCostMicroUsd: 3000n }));

    await harness.worker.processNext();

    const job = harness.store.job();
    expect(job.stopReason).toBe(DeepJobStopReason.COST_CAP);
    expect(job.status).not.toBe(ResearchJobStatus.FAILED);
    expect([ResearchJobStatus.COMPLETED, ResearchJobStatus.COMPLETED_PARTIAL]).toContain(
      job.status,
    );
    expect(Number(job.costMicroUsd)).toBeLessThanOrEqual(3000);
    const bundle = harness.store.finals[0]?.bundle;
    expect(bundle?.items.length).toBeGreaterThan(0);
    expect(bundle?.warnings.join(' ')).toContain('spending limit');
  });

  it('keeps reading the pages it already found after the last search the cap allowed', async () => {
    harness.store.add(makeJob({ maxQueries: 100, maxPages: 40, maxCostMicroUsd: 3000n }));

    await harness.worker.processNext();

    expect(harness.fetchPage.mock.calls.length).toBeGreaterThan(0);
  });

  it.each([
    [{ searchesSent: 5, searchesAnswered: 5, pagesFailed: 0 }, ResearchJobStatus.COMPLETED],
    [{ searchesSent: 5, searchesAnswered: 3, pagesFailed: 0 }, ResearchJobStatus.COMPLETED],
  ])('maps the cap to a finished job (never FAILED) when sources exist: %j', (coverage, status) => {
    expect(
      endStatusOf(DeepJobStopReason.COST_CAP, true, {
        ...coverage,
        pagesRead: 3,
        pagesPlanned: 3,
        pagesReplaced: 0,
        linksSeen: 9,
        languages: [],
      } as never),
    ).toBe(status);
  });

  it('fails only when the cap was reached with nothing found at all', () => {
    expect(endStatusOf(DeepJobStopReason.COST_CAP, false, {} as never)).toBe(
      ResearchJobStatus.FAILED,
    );
  });
});
