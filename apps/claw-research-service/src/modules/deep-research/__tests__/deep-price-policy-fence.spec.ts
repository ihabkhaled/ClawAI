import { DeepResearchReportOutcome, EventPattern } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { type ResearchJob, ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';
import { readDeepDiscoveryTunables } from '../utilities/deep-discovery-tunables.utility';
import { DeepJobHandoverManager } from '../managers/deep-job-handover.manager';
import { DeepJobReportWritebackService } from '../services/deep-job-report-writeback.service';
import { DeepJobSettlementService } from '../services/deep-job-settlement.service';
import { DeepJobSourcesReadyService } from '../services/deep-job-sources-ready.service';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import { DEFAULT_DEEP_PLANNER_LIMITS } from '../utilities/deep-planner-limits.utility';
import { evidenceOf } from '../utilities/deep-evidence.utility';
import { toJobView } from '../utilities/deep-job-view.utility';
import {
  hasNewerPricePolicy,
  implementsPricePolicy,
  newestPricePolicy,
} from '../utilities/deep-price-policy.utility';
import { makeJob } from './deep-research-harness';

const NEWER = 2;
const writing = (over: Partial<ResearchJob> = {}): ResearchJob =>
  makeJob({ status: ResearchJobStatus.WRITING, reportRequestedAt: new Date(), ...over });

describe('which price rules this image runs', () => {
  it('runs a job without a version and version 1, and nothing newer', () => {
    expect([null, 1, NEWER, 99].map(implementsPricePolicy)).toEqual([true, true, false, false]);
    expect([null, 1, NEWER].map(hasNewerPricePolicy)).toEqual([false, false, true]);
  });
});

describe('the sources-ready message', () => {
  const publisher = () => {
    const publishConfirmed = vi.fn(async () => {});
    return {
      publishConfirmed,
      service: new DeepJobSourcesReadyService({ publishConfirmed } as never),
    };
  };

  it.each([null, 1])('keeps its old name and shape for version %s', async (pricePolicyVersion) => {
    const { publishConfirmed, service } = publisher();
    await expect(service.publish(writing({ pricePolicyVersion }))).resolves.toBe(true);
    expect(publishConfirmed).toHaveBeenCalledExactlyOnceWith(
      EventPattern.RESEARCH_DEEP_JOB_SOURCES_READY,
      expect.not.objectContaining({ pricePolicyVersion: expect.anything() }),
    );
  });

  it('goes out under the new name only for a newer rule, with the rule in it', async () => {
    const { publishConfirmed, service } = publisher();
    await expect(service.publish(writing({ pricePolicyVersion: NEWER }))).resolves.toBe(true);
    expect(publishConfirmed).toHaveBeenCalledExactlyOnceWith(
      EventPattern.RESEARCH_DEEP_JOB_PRICED_SOURCES_READY,
      expect.objectContaining({ jobId: 'job-1', pricePolicyVersion: NEWER }),
    );
  });
});

describe('a job of a rule this image does not run', () => {
  const ended = makeJob({
    status: ResearchJobStatus.COMPLETED,
    reportMarkdown: 'text',
    requestKey: 'page:1',
    billing: ResearchJobBilling.PAID,
    pricePolicyVersion: NEWER,
  });

  it('is never asked for: this image names no rule at a start', () => {
    expect(newestPricePolicy()).toEqual({});
  });

  it('is not settled, not stamped and still owed', async () => {
    const jobs = { findById: async () => ended, noteSettleTry: vi.fn(), markSettled: vi.fn() };
    const allowance = { settle: vi.fn() };
    const service = new DeepJobSettlementService(jobs as never, allowance as never);

    await expect(service.settle(ended.id)).resolves.toBe(false);

    expect(allowance.settle).not.toHaveBeenCalled();
    expect(jobs.noteSettleTry).not.toHaveBeenCalled();
    expect(jobs.markSettled).not.toHaveBeenCalled();
  });

  it('is not handed over again by id', async () => {
    const publish = vi.fn(async () => true);
    const evidence = { savePlanDocument: vi.fn() };
    const manager = new DeepJobHandoverManager(
      { findById: async () => writing({ pricePolicyVersion: NEWER }) } as never,
      evidence as never,
      { publish } as never,
      new DeepPlannerLimitsService(),
    );

    await expect(manager.publish('job-1')).resolves.toBe(false);

    expect(publish).not.toHaveBeenCalled();
    expect(evidence.savePlanDocument).not.toHaveBeenCalled();
  });

  it.each([DeepResearchReportOutcome.WRITTEN, DeepResearchReportOutcome.FAILED])(
    'answers a %s write-back with 503, so the writer keeps the report and tries again',
    async (outcome) => {
      const evidence = { saveReport: vi.fn(), citationNumbers: vi.fn() };
      const handover = { endWithoutReport: vi.fn() };
      const service = new DeepJobReportWritebackService(
        { findOwned: async () => writing({ pricePolicyVersion: NEWER }) } as never,
        evidence as never,
        handover as never,
        new DeepPlannerLimitsService(),
      );

      const answer = service.apply('job-1', { userId: 'user-1', outcome, markdown: 'text' });

      await expect(answer).rejects.toMatchObject({
        code: 'DEEP_RESEARCH_PRICE_POLICY_UNKNOWN',
        status: 503,
      });
      expect(evidence.saveReport).not.toHaveBeenCalled();
      expect(handover.endWithoutReport).not.toHaveBeenCalled();
    },
  );

  it('is shown with the limits it was started with, not recomputed ones', () => {
    const caps = { maxQueries: 7, maxPages: 3, maxMinutes: 2, maxCostMicroUsd: 1_234_567n };
    const view = toJobView(
      makeJob({ ...caps, pricePolicyVersion: NEWER }),
      new Date(),
      null,
      readDeepDiscoveryTunables(),
    );
    expect(view.caps).toStrictEqual({ maxQueries: 7, maxPages: 3, maxMinutes: 2 });
  });
});

describe('the evidence answer', () => {
  it('names the price rule only when the job has one', () => {
    const of = (pricePolicyVersion: number | null) =>
      evidenceOf(writing({ pricePolicyVersion }), [], null, DEFAULT_DEEP_PLANNER_LIMITS);
    expect(of(null)).not.toHaveProperty('pricePolicyVersion');
    expect(of(NEWER)).toMatchObject({ pricePolicyVersion: NEWER });
  });
});
