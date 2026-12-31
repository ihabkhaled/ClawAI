// The image that DOES run the newer rule, on the same REAL PostgreSQL: its hand-over goes out under the new event
// name, is sent again until a report comes back, takes one report, and gives everything back when none ever comes.
// Runs only when DEEP_PRICE_POLICY_PG_URL names a THROWAWAY database with the research migrations applied.
import { EventPattern } from '@claw/shared-types';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchJobStatus } from '../../../generated/prisma';
import type { PrismaDatabase } from '../../../generated/prisma/client';
import { DeepJobHandoverManager } from '../managers/deep-job-handover.manager';
import { ResearchJobChargeRepository } from '../repositories/research-job-charge.repository';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepJobMoneyService } from '../services/deep-job-money.service';
import { DeepJobReportWritebackService } from '../services/deep-job-report-writeback.service';
import { DeepJobSettlementService } from '../services/deep-job-settlement.service';
import { DeepJobSourcesReadyService } from '../services/deep-job-sources-ready.service';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import { documentFromDraft } from '../utilities/deep-plan-document.utility';
import { DEFAULT_DEEP_PLANNER_LIMITS as LIMITS } from '../utilities/deep-planner-limits.utility';
import { emptyPlanState } from '../utilities/deep-job-plan-state.utility';
import { codePlanOf } from '../utilities/deep-plan-vetting.utility';
import { addJob, connect, emptyJobs, NEWER } from './deep-price-policy-pg-harness';
import { makeJob } from './deep-research-harness';

vi.mock('../constants/deep-price-policy.constants', async (original) => ({
  ...(await original<object>()),
  DEEP_IMPLEMENTED_PRICE_POLICIES: [1, 2],
}));

const URL = process.env['DEEP_PRICE_POLICY_PG_URL'];
const MINUTE = 60_000;

describe.skipIf(URL === undefined)('a newer price rule on the image that runs it', () => {
  let prisma: PrismaDatabase;

  const rig = async () => {
    const asked = new Date();
    const plan = documentFromDraft(codePlanOf(makeJob(), LIMITS), {
      catalogSites: [],
      scheduled: 0,
      queries: [],
      reserve: [],
    });
    const job = await addJob(prisma, {
      status: ResearchJobStatus.WRITING,
      pricePolicyVersion: NEWER,
      reportRequestedAt: asked,
      searchesAnswered: 3,
      searchCalls: 3,
      costMicroUsd: 1_000n,
      planState: { ...emptyPlanState(), searchUnits: { answered: 3, failed: 1 } },
      researchPlan: {
        ...plan,
        handover: {
          requestedAt: asked.toISOString(),
          publishAttempts: 0,
          lastPublishAttemptAt: null,
          publishedAt: null,
        },
      } as never,
    });
    const repo = new ResearchJobRepository(prisma as never);
    const evidence = new ResearchJobEvidenceRepository(prisma as never);
    const publishConfirmed = vi.fn(async (_pattern: string, _payload: unknown) => {});
    const allowance = { settle: vi.fn(async () => {}) };
    const settlement = new DeepJobSettlementService(
      repo,
      allowance as never,
      undefined,
      undefined,
      undefined,
      new DeepJobMoneyService(new ResearchJobChargeRepository(prisma as never), allowance as never),
    );
    const ender = { ended: async (id: string) => void (await settlement.settle(id)) };
    const limits = new DeepPlannerLimitsService();
    const handover = new DeepJobHandoverManager(
      repo,
      evidence,
      new DeepJobSourcesReadyService({ publishConfirmed } as never),
      limits,
      ender,
    );
    const writeback = new DeepJobReportWritebackService(repo, evidence, handover, limits, ender);
    const sweepAfter = (minutesLater: number) =>
      handover.sweep(new Date(asked.getTime() + minutesLater * MINUTE));
    return { job, repo, publishConfirmed, allowance, writeback, sweepAfter };
  };

  beforeAll(() => {
    prisma = connect(URL as string);
  });
  beforeEach(() => emptyJobs(prisma));
  afterAll(() => prisma.close());

  it('is sent again under its own name until the one report arrives, then stops and settles once', async () => {
    const { job, repo, publishConfirmed, allowance, writeback, sweepAfter } = await rig();
    await sweepAfter(LIMITS.retryMinutes + 1);
    await sweepAfter(2 * LIMITS.retryMinutes + 2);
    expect(publishConfirmed).toHaveBeenCalledTimes(2);
    for (const [pattern, payload] of publishConfirmed.mock.calls) {
      expect(pattern).toBe(EventPattern.RESEARCH_DEEP_JOB_PRICED_SOURCES_READY);
      expect(payload).toMatchObject({ jobId: job.id, pricePolicyVersion: NEWER });
    }

    const report = { userId: job.userId, outcome: 'WRITTEN', markdown: 'first' } as never;
    await expect(writeback.apply(job.id, report)).resolves.toMatchObject({ applied: true });
    const again = { userId: job.userId, outcome: 'WRITTEN', markdown: 'second' } as never;
    await expect(writeback.apply(job.id, again)).resolves.toMatchObject({ applied: false });
    await sweepAfter(3 * LIMITS.retryMinutes + 3);

    expect(publishConfirmed).toHaveBeenCalledTimes(2);
    expect((await repo.findById(job.id))?.reportMarkdown).toBe('first');
    expect(allowance.settle).toHaveBeenCalledExactlyOnceWith({
      userId: job.userId,
      requestId: job.requestKey,
      settlement: 'CONSUME',
      spentMicroUsd: 1_000,
      pricePolicyVersion: NEWER,
      cause: 'DELIVERED',
      lines: [{ key: 'BASE', usedCostMicroUsd: 1_000, ran: true, countedUnits: 4, doneUnits: 3 }],
    });
  });

  it('ends without a report when none ever comes, and gives everything back', async () => {
    const { job, repo, allowance, sweepAfter } = await rig();
    await sweepAfter(LIMITS.windowMinutes + 1);
    // The writer's last call comes first: a writer that is still there sends what it has.
    expect((await repo.findById(job.id))?.status).toBe(ResearchJobStatus.WRITING);
    await sweepAfter(LIMITS.windowMinutes + LIMITS.retryMinutes + 2);

    expect(await repo.findById(job.id)).toMatchObject({
      status: ResearchJobStatus.COMPLETED_PARTIAL,
      stopReason: 'REPORT_NOT_WRITTEN',
      reportMarkdown: null,
      settledAt: expect.any(Date),
    });
    expect(allowance.settle).toHaveBeenCalledExactlyOnceWith({
      userId: job.userId,
      requestId: job.requestKey,
      settlement: 'RELEASE',
    });
  });
});
