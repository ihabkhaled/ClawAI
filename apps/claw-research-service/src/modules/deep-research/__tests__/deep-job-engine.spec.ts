import { DeepResearchSettlement } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import {
  type ResearchJob,
  type ResearchJobSource,
  ResearchJobStatus,
} from '../../../generated/prisma';
import { DeepJobHandoverManager } from '../managers/deep-job-handover.manager';
import { DeepJobPlannerManager } from '../managers/deep-job-planner.manager';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { DeepJobReportWritebackService } from '../services/deep-job-report-writeback.service';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import { DEFAULT_DEEP_PLANNER_LIMITS as LIMITS } from '../utilities/deep-planner-limits.utility';
import { deepReportWritebackSchema } from '../dto/deep-job-report.dto';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepAllowanceUnavailableError } from '../errors/deep-allowance-unavailable.error';
import { makeAdmission, startRequest } from './deep-admission-harness';
import { SOURCE_COLUMN_DEFAULTS } from './deep-research-row-defaults';
import type { DeepJobSliceContext } from '../types/deep-research.types';
import type { EvidenceBundle } from '../../research/types/evidence-bundle.types';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const minute = 60_000;

type Where = Record<string, unknown>;
const matches = (row: Record<string, unknown>, where: Where): boolean =>
  Object.entries(where).every(([key, want]) => {
    if (key === 'AND' || key === 'OR') {
      const parts = want as Where[];
      return key === 'AND'
        ? parts.every((part) => matches(row, part))
        : parts.some((part) => matches(row, part));
    }
    const have = row[key];
    if (want !== null && typeof want === 'object') {
      const spec = want as { in?: unknown[]; not?: unknown };
      if (spec.in !== undefined) {
        return spec.in.includes(have);
      }
      if ('not' in spec) {
        return have !== spec.not;
      }
    }
    return have === want;
  });

/** The database the engine writes, over the admission store's rows (the same rows the settlement reads). */
function makeEngine() {
  const rig = makeAdmission();
  const sources: ResearchJobSource[] = [];
  const rows = rig.store.rows;
  const prisma = {
    researchJob: {
      updateMany: vi.fn(
        async ({ where, data }: { where: Where; data: Record<string, unknown> }) => {
          const hit = [...rows.values()].filter((row) => matches(row as never, where));
          for (const row of hit) {
            rows.set(row.id, { ...row, ...data } as ResearchJob);
          }
          return { count: hit.length };
        },
      ),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => rows.get(where.id) ?? null),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => rows.get(where.id)),
      findMany: vi.fn(async ({ where }: { where: Where }) =>
        [...rows.values()].filter((row) => matches(row as never, where)),
      ),
    },
    researchJobSource: {
      updateMany: vi.fn(
        async ({ where, data }: { where: Where; data: Record<string, unknown> }) => {
          let count = 0;
          for (const [index, source] of sources.entries()) {
            if (matches(source as never, where)) {
              sources[index] = { ...source, ...data } as ResearchJobSource;
              count += 1;
            }
          }
          return { count };
        },
      ),
      findMany: vi.fn(async ({ where }: { where: Where }) =>
        sources.filter((source) => matches(source as never, where)),
      ),
    },
    researchRun: { updateMany: vi.fn(async () => ({ count: 1 })) },
    researchCostEntry: { updateMany: vi.fn(async () => ({ count: 1 })) },
    researchCatalogSource: { findMany: vi.fn(async () => []) },
    $transaction: async <T>(work: (tx: unknown) => Promise<T>) => work(prisma),
  };
  const evidence = new ResearchJobEvidenceRepository(prismaDouble(prisma));
  const jobs = {
    findById: rig.store.findById,
    findOwned: async (id: string, userId: string) => {
      const job = rows.get(id);
      return job?.userId === userId ? job : null;
    },
  };
  const published = vi.fn(async () => true);
  const notified = vi.fn();
  const planner = new DeepPlannerLimitsService();
  const handover = new DeepJobHandoverManager(
    jobs as never,
    evidence,
    { publish: published } as never,
    planner,
    rig.ends,
    { notifyInBackground: notified } as never,
  );
  const writeback = new DeepJobReportWritebackService(
    jobs as never,
    evidence,
    handover,
    planner,
    rig.ends,
    { notifyInBackground: notified } as never,
  );
  const body = (over: Record<string, unknown> = {}) =>
    deepReportWritebackSchema.parse({
      userId: 'user-1',
      outcome: 'WRITTEN',
      markdown: 'Findings [1] and [2].',
      ...over,
    });
  return { rig, rows, sources, prisma, evidence, handover, writeback, published, notified, body };
}

const bundle = { intent: 'q', items: [], warnings: [] } as unknown as EvidenceBundle;
const models = (content: string | null) => ({
  open: vi.fn(async () => ({ choice: {}, connection: {}, ledgerKey: 'k' })),
  call: vi.fn(async () => ({ content, spend: {} })),
});

/** Start a job as the owner would, run it to the point where search and notes are done. */
async function startedJob(e: ReturnType<typeof makeEngine>, plannerContent: string | null) {
  const view = await e.rig.service.start(startRequest({ userId: 'user-1' }));
  const claimed = {
    ...e.rows.get(view.id)!,
    status: ResearchJobStatus.RUNNING,
    leaseToken: 'lease-1',
    researchPlan: null,
    queriesUsed: 0,
  } as ResearchJob;
  e.rows.set(claimed.id, claimed);
  const context = {
    job: claimed,
    leaseToken: 'lease-1',
    settings: { searchIntervalMs: 2_000 },
    limits: { leaseMs: 120_000, jobsAtOnce: 1 },
  } as unknown as DeepJobSliceContext;
  const plannerManager = new DeepJobPlannerManager(
    models(plannerContent) as never,
    e.evidence,
    new DeepPlannerLimitsService(),
    { heartbeat: async () => ({ cancelRequested: false, finishing: false }) } as never,
  );
  await plannerManager.ensure(context);
  // Search and notes are the other slices' work; here their result is what they store on the rows.
  e.rows.set(claimed.id, {
    ...e.rows.get(claimed.id)!,
    queriesUsed: 4,
    searchCalls: 4,
    sourcesFound: 2,
  } as ResearchJob);
  e.sources.push(
    {
      ...SOURCE_COLUMN_DEFAULTS,
      id: 'a',
      jobId: claimed.id,
      url: 'https://a.example/',
      host: 'a.example',
      title: 'A',
      snippet: 's',
      note: 'a note',
      fetched: true,
    } as ResearchJobSource,
    {
      ...SOURCE_COLUMN_DEFAULTS,
      id: 'b',
      jobId: claimed.id,
      url: 'https://b.example/',
      host: 'b.example',
      title: 'B',
      snippet: 's',
    } as ResearchJobSource,
  );
  return e.rows.get(claimed.id)!;
}

const handOver = async (e: ReturnType<typeof makeEngine>, job: ResearchJob) =>
  e.handover.handOver(
    { ...job, leaseToken: 'lease-1' },
    'lease-1',
    DeepJobStopReason.NO_NEW_QUERIES,
    bundle,
  );

describe('a job from start to a delivered report is charged once', () => {
  it('starts, plans, searches, notes, hands over, gets its report and is consumed exactly once', async () => {
    const e = makeEngine();
    const job = await startedJob(
      e,
      JSON.stringify({
        queries: [{ q: 'solar panel recycling law' }],
        subQuestions: ['Who pays?'],
      }),
    );

    expect(e.rows.get(job.id)?.researchPlan).not.toBeNull();
    expect(await handOver(e, job)).toBe(true);
    expect(await e.handover.publish(job.id)).toBe(true);
    // Writing counts as active: nothing is owed yet, nothing is told to auth-service.
    expect(e.rows.get(job.id)?.status).toBe(ResearchJobStatus.WRITING);
    expect(e.rig.allowance.settleCalls).toHaveLength(0);

    const first = await e.writeback.apply(job.id, e.body());
    const again = await e.writeback.apply(job.id, e.body({ markdown: 'Another [1].' }));
    await e.rig.ends.ended(job.id);
    await e.rig.settlement.retryOwed();

    expect(first).toMatchObject({ applied: true, status: 'COMPLETED' });
    expect(again.applied).toBe(false);
    expect(e.rig.allowance.settlements.get(`user-1:${job.requestKey}`)).toBe(
      DeepResearchSettlement.CONSUME,
    );
    expect(
      e.rig.allowance.settleCalls.filter(
        (call) => call.settlement === DeepResearchSettlement.CONSUME,
      ),
    ).toHaveLength(1);
    expect(e.rows.get(job.id)?.settledAt).not.toBeNull();
  });

  it('finishes with the planner off and the notes off: only the search hits are numbered', async () => {
    const e = makeEngine();
    const job = await startedJob(e, null);
    // The planner role gave nothing (off or empty): the plan is the code's own and the job still goes on.
    expect(e.rows.get(job.id)?.researchPlan).toMatchObject({ source: 'CODE' });

    expect(await handOver(e, job)).toBe(true);
    await e.writeback.apply(job.id, e.body({ markdown: 'Only hits [1] and [2].' }));

    expect(e.rows.get(job.id)?.status).toBe(ResearchJobStatus.COMPLETED);
    expect(e.rig.allowance.settlements.get(`user-1:${job.requestKey}`)).toBe(
      DeepResearchSettlement.CONSUME,
    );
  });
});

describe('no report delivered gives the count and the dollar back', () => {
  it('a writer that never answers: the window ends the job and it is released once', async () => {
    const e = makeEngine();
    const job = await startedJob(e, null);
    await handOver(e, job);

    await e.handover.sweep(new Date(Date.now() + (LIMITS.windowMinutes + 1) * minute));
    await e.rig.settlement.retryOwed();

    expect(e.rows.get(job.id)).toMatchObject({
      status: ResearchJobStatus.COMPLETED_PARTIAL,
      reportMarkdown: null,
    });
    expect(e.rig.allowance.settlements.get(`user-1:${job.requestKey}`)).toBe(
      DeepResearchSettlement.RELEASE,
    );
    expect(e.rig.allowance.settleCalls.map((call) => call.settlement)).toEqual([
      DeepResearchSettlement.RELEASE,
    ]);
  });

  it('a writer that says it failed releases at once, even with sources found', async () => {
    const e = makeEngine();
    const job = await startedJob(e, null);
    await handOver(e, job);

    await e.writeback.apply(job.id, e.body({ outcome: 'FAILED', markdown: undefined }));

    expect(e.rows.get(job.id)?.sourcesFound).toBe(2);
    expect(e.rig.allowance.settlements.get(`user-1:${job.requestKey}`)).toBe(
      DeepResearchSettlement.RELEASE,
    );
  });
});

describe('a late report never charges twice', () => {
  it('after the release was settled it is stored, and nothing more is told to auth-service', async () => {
    const e = makeEngine();
    const job = await startedJob(e, null);
    await handOver(e, job);
    await e.handover.sweep(new Date(Date.now() + (LIMITS.windowMinutes + 1) * minute));
    expect(e.rig.allowance.settleCalls).toHaveLength(1);

    const late = await e.writeback.apply(job.id, e.body());
    await e.rig.settlement.retryOwed();
    await e.writeback.apply(job.id, e.body({ markdown: 'Later still [1].' }));

    expect(late.applied).toBe(true);
    expect(e.rows.get(job.id)?.reportMarkdown).toBe('Findings [1] and [2].');
    // The job was refunded in full; the late text is delivered but there is no second charge.
    expect(e.rig.allowance.settleCalls).toHaveLength(1);
    expect(e.rig.allowance.settlements.get(`user-1:${job.requestKey}`)).toBe(
      DeepResearchSettlement.RELEASE,
    );
  });

  it('before the release settled (auth-service was down), the report turns it into one consume', async () => {
    const e = makeEngine();
    const job = await startedJob(e, null);
    await handOver(e, job);
    e.rig.allowance.failSettle = 1;
    await e.handover.sweep(new Date(Date.now() + (LIMITS.windowMinutes + 1) * minute));
    expect(e.rows.get(job.id)?.settledAt).toBeNull();

    await e.writeback.apply(job.id, e.body());
    await e.rig.settlement.retryOwed();

    expect(e.rig.allowance.settlements.get(`user-1:${job.requestKey}`)).toBe(
      DeepResearchSettlement.CONSUME,
    );
    expect(
      e.rig.allowance.settleCalls.filter(
        (call) => call.settlement === DeepResearchSettlement.CONSUME,
      ),
    ).toHaveLength(1);
    expect(e.rows.get(job.id)?.settledAt).not.toBeNull();
  });

  it('a crash between the saved report and the end handling is settled by the retry loop, once', async () => {
    const e = makeEngine();
    const job = await startedJob(e, null);
    await handOver(e, job);
    const ended = vi.spyOn(e.rig.ends, 'ended').mockRejectedValueOnce(new Error('process died'));

    await expect(e.writeback.apply(job.id, e.body())).rejects.toThrow('process died');
    expect(e.rows.get(job.id)?.reportMarkdown).not.toBeNull();
    ended.mockRestore();
    await e.rig.settlement.retryOwed();
    await e.rig.settlement.retryOwed();

    expect(
      e.rig.allowance.settleCalls.filter(
        (call) => call.settlement === DeepResearchSettlement.CONSUME,
      ),
    ).toHaveLength(1);
    expect(DeepAllowanceUnavailableError).toBeDefined();
  });
});

describe('a restart in the middle keeps the order and the place in line', () => {
  it('a new process finds the job waiting for its report, resends the message and leaves the queue as it was', async () => {
    const e = makeEngine();
    const waiting = await startedJob(e, null);
    await handOver(e, waiting);
    const second = await e.rig.service.start(startRequest({ userId: 'user-2' }));
    const third = await e.rig.service.start(startRequest({ userId: 'user-3' }));
    const before = await e.rig.store.queuedOrder();

    // The process restarts: new manager instances over the same rows, an old message that never left.
    const restarted = new DeepJobHandoverManager(
      { findById: e.rig.store.findById } as never,
      e.evidence,
      { publish: e.published } as never,
      new DeepPlannerLimitsService(),
      e.rig.ends,
    );
    await restarted.sweep(new Date(Date.now() + (LIMITS.retryMinutes + 1) * minute));

    expect(e.published).toHaveBeenCalledTimes(1);
    expect(await e.rig.store.queuedOrder()).toEqual(before);
    expect(before).toEqual([second.id, third.id]);
    expect(e.rows.get(waiting.id)?.status).toBe(ResearchJobStatus.WRITING);
  });
});

describe('the hand-over switch', () => {
  it('is on by default, so a job waits for the chat writer instead of ending with no report', () => {
    const e = makeEngine();

    expect(e.handover.enabled()).toBe(true);
    expect(new DeepPlannerLimitsService().current().handoverEnabled).toBe(true);
    expect(LIMITS.handoverEnabled).toBe(true);
  });
});
