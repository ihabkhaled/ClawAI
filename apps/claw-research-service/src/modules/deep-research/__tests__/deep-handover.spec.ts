import { UnauthorizedException } from '@nestjs/common';
import { DeepResearchReportOutcome } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import {
  type ResearchJob,
  type ResearchJobSource,
  ResearchJobStatus,
} from '../../../generated/prisma';
import { DeepResearchEvidenceController } from '../controllers/deep-research-evidence.controller';
import { deepReportWritebackSchema } from '../dto/deep-job-report.dto';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepJobFinalizeManager } from '../managers/deep-job-finalize.manager';
import { DeepJobHandoverManager } from '../managers/deep-job-handover.manager';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { DeepJobEvidenceService } from '../services/deep-job-evidence.service';
import { DeepJobReportWritebackService } from '../services/deep-job-report-writeback.service';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import { DeepReportFundingService } from '../services/deep-report-funding.service';
import { settleDecisionOf } from '../utilities/deep-job-settlement.utility';
import { DEFAULT_DEEP_PLANNER_LIMITS as LIMITS } from '../utilities/deep-planner-limits.utility';
import { SOURCE_COLUMN_DEFAULTS } from './deep-research-row-defaults';
import { makeJob } from './deep-research-harness';
import type { EvidenceBundle } from '../../research/types/evidence-bundle.types';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

vi.mock('../constants/deep-price-policy.constants', async (original) => ({
  ...(await original<object>()),
  DEEP_IMPLEMENTED_PRICE_POLICIES: [1, 2],
}));
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32) }) },
}));

/**
 * A small in-memory database for the one table the hand-over writes, so the REAL repository runs and the rules
 * "first report wins" and "a late report replaces a source-list-only result once" are proven where they are enforced.
 */
class FakeDb {
  jobs = new Map<string, ResearchJob>();
  sources: ResearchJobSource[] = [];

  private matches(job: ResearchJob, where: Record<string, unknown>): boolean {
    return Object.entries(where).every(([key, want]) => {
      if (key === 'AND' || key === 'OR') {
        const parts = want as Record<string, unknown>[];
        return key === 'AND'
          ? parts.every((part) => this.matches(job, part))
          : parts.some((part) => this.matches(job, part));
      }
      const have = (job as Record<string, unknown>)[key];
      return want !== null && typeof want === 'object' && 'in' in (want as object)
        ? (want as { in: unknown[] }).in.includes(have)
        : have === want;
    });
  }

  researchJob = {
    updateMany: vi.fn(
      async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const hit = [...this.jobs.values()].filter((job) => this.matches(job, where));
        for (const job of hit) {
          Object.assign(job, data);
        }
        return { count: hit.length };
      },
    ),
    findUnique: vi.fn(
      async ({ where }: { where: { id: string } }) => this.jobs.get(where.id) ?? null,
    ),
    findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
      [...this.jobs.values()].filter((job) => job.status === where['status']),
    ),
  };
  researchJobSource = {
    findMany: vi.fn(async ({ where }: { where: { jobId: string } }) =>
      this.sources.filter((s) => s.jobId === where.jobId && s.citationIndex !== null),
    ),
  };
}

const source = (id: string, index: number | null): ResearchJobSource =>
  ({
    ...SOURCE_COLUMN_DEFAULTS,
    id,
    jobId: 'job-1',
    citationIndex: index,
    snippet: 'a snippet',
    title: 'A title',
    url: `https://${id}.example/`,
    host: `${id}.example`,
  }) as ResearchJobSource;

function setup(over: Partial<ResearchJob> = {}) {
  const db = new FakeDb();
  const job = makeJob({
    status: ResearchJobStatus.WRITING,
    reportRequestedAt: new Date(),
    userId: 'owner',
    ...over,
  });
  db.jobs.set(job.id, job);
  db.sources = [source('a', 1), source('b', 2), source('c', null)];
  const repo = new ResearchJobEvidenceRepository(prismaDouble(db));
  const jobs = {
    findOwned: vi.fn(async (id: string, userId: string) =>
      db.jobs.get(id)?.userId === userId ? (db.jobs.get(id) ?? null) : null,
    ),
    findById: vi.fn(async (id: string) => db.jobs.get(id) ?? null),
  };
  const ended = vi.fn(async () => {});
  const notify = vi.fn();
  const published = vi.fn(async () => true);
  const handover = new DeepJobHandoverManager(
    jobs as never,
    repo,
    { publish: published } as never,
    new DeepPlannerLimitsService(),
    { ended } as never,
    { notifyInBackground: notify } as never,
  );
  const writeback = new DeepJobReportWritebackService(
    jobs as never,
    repo,
    handover,
    new DeepPlannerLimitsService(),
    { ended } as never,
    { notifyInBackground: notify } as never,
  );
  return { db, job, repo, jobs, ended, notify, published, handover, writeback };
}

const body = (over: Record<string, unknown> = {}) =>
  deepReportWritebackSchema.parse({
    userId: 'owner',
    outcome: 'WRITTEN',
    markdown: 'Findings [1] and [2] and [7].',
    ...over,
  });

describe('the report coming back', () => {
  it('stores the first report, removes a citation of a source that does not exist, and ends the job', async () => {
    const { db, writeback, ended, notify } = setup();

    const answer = await writeback.apply(
      'job-1',
      body({ provider: 'GEMINI', model: 'm', wordCount: 999_999 }),
    );

    expect(answer).toMatchObject({ applied: true, status: 'COMPLETED' });
    const stored = db.jobs.get('job-1');
    expect(stored?.reportMarkdown).toBe('Findings [1] and [2] and.');
    expect(stored).toMatchObject({
      reportProvider: 'GEMINI',
      reportModel: 'm',
      reportWordCount: 5,
    });
    expect(stored?.finishedAt).not.toBeNull();
    expect(ended).toHaveBeenCalledWith('job-1', true);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('ignores a second report: the first one wins and nothing is announced twice', async () => {
    const { db, writeback, ended } = setup();
    await writeback.apply('job-1', body({ markdown: 'First [1].' }));

    const again = await writeback.apply('job-1', body({ markdown: 'Second [2].' }));

    expect(again).toMatchObject({ applied: false, status: 'COMPLETED' });
    expect(db.jobs.get('job-1')?.reportMarkdown).toBe('First [1].');
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('lets a late report replace a source-list-only result exactly once, keeping the end time', async () => {
    const ended = new Date('2026-12-17T00:00:00Z');
    const { db, writeback } = setup({
      status: ResearchJobStatus.COMPLETED_PARTIAL,
      finishedAt: ended,
    });

    const late = await writeback.apply('job-1', body({ markdown: 'Late [1].' }));
    const repeat = await writeback.apply('job-1', body({ markdown: 'Later still [1].' }));

    expect(late).toMatchObject({ applied: true, status: 'COMPLETED' });
    expect(repeat.applied).toBe(false);
    expect(db.jobs.get('job-1')).toMatchObject({ reportMarkdown: 'Late [1].', finishedAt: ended });
  });

  it('keeps a job partial when the writer says the text ends early', async () => {
    const { db, writeback } = setup();

    await writeback.apply('job-1', body({ partial: true }));

    expect(db.jobs.get('job-1')?.status).toBe(ResearchJobStatus.COMPLETED_PARTIAL);
  });

  it("treats another user's job as not found, whatever it asks", async () => {
    const { db, writeback } = setup();

    await expect(writeback.apply('job-1', body({ userId: 'intruder' }))).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      writeback.apply(
        'job-1',
        body({ userId: 'intruder', outcome: 'FAILED', markdown: undefined }),
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect(db.jobs.get('job-1')?.status).toBe(ResearchJobStatus.WRITING);
    expect(db.jobs.get('job-1')?.reportMarkdown).toBeNull();
  });

  it.each([
    ['an empty report', ' '],
    ['a report over the limit', 'x'.repeat(LIMITS.reportMaxChars + 1)],
  ])('refuses %s', async (_name, markdown) => {
    const { writeback, db } = setup();

    await expect(writeback.apply('job-1', body({ markdown }))).rejects.toMatchObject({
      status: 409,
    });
    expect(db.jobs.get('job-1')?.reportMarkdown).toBeNull();
  });

  it.each([ResearchJobStatus.RUNNING, ResearchJobStatus.CANCELLED, ResearchJobStatus.FAILED])(
    'refuses a report for a job that is %s',
    async (status) => {
      const { writeback } = setup({ status });

      await expect(writeback.apply('job-1', body())).rejects.toMatchObject({ status: 409 });
    },
  );

  it('ends a waiting job with its source list at once when the writer failed', async () => {
    const { db, writeback, ended } = setup();

    const answer = await writeback.apply('job-1', body({ outcome: 'FAILED', markdown: undefined }));

    expect(answer).toMatchObject({ applied: true, status: 'COMPLETED_PARTIAL' });
    expect(db.jobs.get('job-1')).toMatchObject({
      status: ResearchJobStatus.COMPLETED_PARTIAL,
      stopReason: DeepJobStopReason.REPORT_NOT_WRITTEN,
    });
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('answers a repeated FAILED without ending anything twice', async () => {
    const { writeback, ended } = setup();
    await writeback.apply('job-1', body({ outcome: 'FAILED', markdown: undefined }));

    const again = await writeback.apply('job-1', body({ outcome: 'FAILED', markdown: undefined }));

    expect(again.applied).toBe(false);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('reads the agreed field name only', () => {
    expect(
      deepReportWritebackSchema.safeParse({ userId: 'u', status: 'WRITTEN', markdown: 'x' })
        .success,
    ).toBe(false);
    expect(
      deepReportWritebackSchema.safeParse({
        userId: 'u',
        outcome: 'WRITTEN',
        markdown: 'x',
        extra: 1,
      }).success,
    ).toBe(false);
    expect(
      deepReportWritebackSchema.safeParse({
        userId: 'u',
        outcome: DeepResearchReportOutcome.FAILED,
      }).success,
    ).toBe(true);
  });
});

describe('the wait for the report', () => {
  const minute = 60_000;

  it('ends a job past its window with the organised source list and notes, once', async () => {
    const { db, handover, ended, notify } = setup({
      reportRequestedAt: new Date(Date.now() - (LIMITS.windowMinutes + 1) * minute),
    });

    await handover.sweep();
    await handover.sweep(new Date(Date.now() + 10 * minute));

    expect(db.jobs.get('job-1')).toMatchObject({
      status: ResearchJobStatus.COMPLETED_PARTIAL,
      stopReason: DeepJobStopReason.REPORT_NOT_WRITTEN,
    });
    expect(ended).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('leaves a job inside its window alone', async () => {
    const { db, handover, published } = setup({ reportRequestedAt: new Date(Date.now() - minute) });

    await handover.sweep();

    expect(db.jobs.get('job-1')?.status).toBe(ResearchJobStatus.WRITING);
    expect(published).not.toHaveBeenCalled();
  });

  it('sends the sources-ready message again when it never went out (a crash between the save and the publish)', async () => {
    const { db, handover, published } = setup({
      reportRequestedAt: new Date(Date.now() - 5 * minute),
      researchPlan: {
        version: 1,
        source: 'CODE',
        language: 'en',
        subQuestions: [],
        queries: [],
        languages: ['en'],
        countries: [],
        catalogSites: [],
        scheduled: 0,
        gapRounds: 0,
        handover: {
          requestedAt: new Date().toISOString(),
          publishAttempts: 0,
          lastPublishAttemptAt: null,
          publishedAt: null,
        },
      } as never,
    });

    await handover.sweep();

    expect(published).toHaveBeenCalledTimes(1);
    const plan = db.jobs.get('job-1')?.researchPlan as {
      handover: { publishedAt: string | null; publishAttempts: number };
    };
    expect(plan.handover.publishedAt).not.toBeNull();
    expect(plan.handover.publishAttempts).toBe(1);
    // Inside the retry time nothing more is sent; after it, still no report, so it goes out again.
    await handover.sweep(new Date(Date.now() + 31_000));
    expect(published).toHaveBeenCalledTimes(1);
    await handover.sweep(new Date(Date.now() + (LIMITS.retryMinutes + 1) * minute));
    expect(published).toHaveBeenCalledTimes(2);
  });

  it('keeps trying, not more than once per retry interval, while the broker is down', async () => {
    const { handover, published } = setup({
      reportRequestedAt: new Date(Date.now() - 5 * minute),
      researchPlan: {
        version: 1,
        source: 'CODE',
        language: 'en',
        subQuestions: [],
        queries: [],
        languages: [],
        countries: [],
        catalogSites: [],
        scheduled: 0,
        gapRounds: 0,
        handover: {
          requestedAt: new Date().toISOString(),
          publishAttempts: 0,
          lastPublishAttemptAt: null,
          publishedAt: null,
        },
      } as never,
    });
    published.mockResolvedValue(false);

    await handover.sweep(new Date());
    await handover.sweep(new Date(Date.now() + 45_000));
    await handover.sweep(new Date(Date.now() + (LIMITS.retryMinutes + 1) * minute));

    expect(published).toHaveBeenCalledTimes(2);
  });

  it('sends the message again when the writer took it and never answered, up to the limit', async () => {
    const { db, handover, published } = setup({
      reportRequestedAt: new Date(Date.now() - minute),
      researchPlan: {
        version: 1,
        source: 'CODE',
        language: 'en',
        subQuestions: [],
        queries: [],
        reserve: [],
        languages: [],
        countries: [],
        catalogSites: [],
        scheduled: 0,
        gapRounds: 0,
        handover: {
          requestedAt: new Date().toISOString(),
          publishAttempts: 1,
          lastPublishAttemptAt: new Date(Date.now() - 3 * minute).toISOString(),
          publishedAt: new Date(Date.now() - 3 * minute).toISOString(),
        },
      } as never,
    });

    await handover.sweep(new Date());
    expect(published).toHaveBeenCalledTimes(1);

    // Four more sends are allowed (5 in all); then it stops and only the window ends the job.
    for (let round = 1; round <= 8; round += 1) {
      await handover.sweep(new Date(Date.now() + round * (LIMITS.retryMinutes + 1) * minute));
    }
    expect(published).toHaveBeenCalledTimes(LIMITS.publishMax - 1);
    const plan = db.jobs.get('job-1')?.researchPlan as { handover: { publishAttempts: number } };
    expect(plan.handover.publishAttempts).toBe(LIMITS.publishMax);
  });

  it('leaves no report in reportMarkdown when the job ends without one, so settlement can release', async () => {
    const { db, handover } = setup({ reportRequestedAt: new Date(Date.now() - 999 * minute) });

    await handover.sweep();

    expect(db.jobs.get('job-1')).toMatchObject({
      status: ResearchJobStatus.COMPLETED_PARTIAL,
      reportMarkdown: null,
    });
  });

  it('a hand-over that lost the lease writes nothing', async () => {
    const { db, repo, job } = setup({ status: ResearchJobStatus.RUNNING, leaseToken: 'mine' });
    const manager = new DeepJobHandoverManager(
      { findById: async () => db.jobs.get('job-1') ?? null } as never,
      { ...repo, sourcesForEvidence: async () => [], handOver: async () => false } as never,
      { publish: vi.fn() } as never,
      new DeepPlannerLimitsService(),
    );

    expect(
      await manager.handOver(job, 'someone-else', DeepJobStopReason.NO_NEW_QUERIES, {
        items: [],
      } as unknown as EvidenceBundle),
    ).toBe(false);
  });
});

describe('the finalizer', () => {
  const bundle = {
    intent: 'q',
    items: [{ id: 'i', title: 't', url: 'https://a.example/', snippet: 's' }],
    warnings: [],
  } as unknown as EvidenceBundle;
  const finalizerOf = (enabled: boolean, handOver: ReturnType<typeof vi.fn>) => {
    const jobs = { finalize: vi.fn(async () => true) };
    const finalizer = new DeepJobFinalizeManager(
      jobs as never,
      { forBundle: async () => [] } as never,
      { persistInBackground: vi.fn() } as never,
      { enabled: () => enabled, handOver, publish: vi.fn(async () => true) } as never,
      { notifyInBackground: vi.fn() } as never,
    );
    return { finalizer, jobs };
  };

  it('with the switch off a finished job ends Completed with no report step', async () => {
    const handOver = vi.fn();
    const { finalizer, jobs } = finalizerOf(false, handOver);
    vi.spyOn(
      finalizer as never as { bundleOf: () => Promise<EvidenceBundle> },
      'bundleOf',
    ).mockResolvedValue(bundle);

    await finalizer.finalize(makeJob(), 'l', DeepJobStopReason.NO_NEW_QUERIES);

    expect(handOver).not.toHaveBeenCalled();
    expect(jobs.finalize).toHaveBeenCalledWith(
      expect.objectContaining({ status: ResearchJobStatus.COMPLETED }),
    );
  });

  it('with the switch on a finished job is handed over instead, and a cancel never is', async () => {
    const handOver = vi.fn(async () => true);
    const { finalizer, jobs } = finalizerOf(true, handOver);
    vi.spyOn(
      finalizer as never as { bundleOf: () => Promise<EvidenceBundle> },
      'bundleOf',
    ).mockResolvedValue(bundle);

    expect(await finalizer.finalize(makeJob(), 'l', DeepJobStopReason.NO_NEW_QUERIES)).toBe(true);
    expect(handOver).toHaveBeenCalledTimes(1);
    expect(jobs.finalize).not.toHaveBeenCalled();

    await finalizer.finalize(makeJob(), 'l', DeepJobStopReason.CANCELLED_BY_USER);
    expect(handOver).toHaveBeenCalledTimes(1);
    expect(jobs.finalize).toHaveBeenCalledWith(
      expect.objectContaining({ status: ResearchJobStatus.CANCELLED }),
    );
  });

  it('reports a lost lease as not finished', async () => {
    const { finalizer } = finalizerOf(
      true,
      vi.fn(async () => false),
    );
    vi.spyOn(
      finalizer as never as { bundleOf: () => Promise<EvidenceBundle> },
      'bundleOf',
    ).mockResolvedValue(bundle);

    expect(await finalizer.finalize(makeJob(), 'l', DeepJobStopReason.NO_NEW_QUERIES)).toBe(false);
  });
});

describe('the internal routes', () => {
  const context = (authorization?: string) =>
    ({ switchToHttp: () => ({ getRequest: () => ({ headers: { authorization } }) }) }) as never;

  it('is guarded by the service token only and mounted under internal/', () => {
    const guards = Reflect.getMetadata('__guards__', DeepResearchEvidenceController) as unknown[];
    expect(guards).toContain(ServiceTokenGuard);
    expect(Reflect.getMetadata('path', DeepResearchEvidenceController)).toBe(
      'internal/research/deep',
    );
    const guard = new ServiceTokenGuard();
    expect(() => guard.canActivate(context('Bearer user-token'))).toThrow(UnauthorizedException);
    expect(guard.canActivate(context(`Service ${'t'.repeat(32)}`))).toBe(true);
  });

  it("gives the evidence of the owner's job only: numbered sources, and a 404 for anyone else", async () => {
    const { db, jobs } = setup();
    db.sources = [source('b', 2), source('a', 1), source('c', null)];
    const planner = new DeepPlannerLimitsService();
    const service = new DeepJobEvidenceService(
      jobs as never,
      { sourcesForEvidence: async () => db.sources } as never,
      planner,
    );

    const evidence = await service.of('job-1', 'owner');

    expect(evidence.sources.map((entry) => entry.index)).toEqual([1, 2]);
    await expect(service.of('job-1', 'intruder')).rejects.toMatchObject({ status: 404 });
    db.jobs.get('job-1')!.status = ResearchJobStatus.CANCELLED;
    await expect(service.of('job-1', 'owner')).rejects.toMatchObject({ status: 404 });
  });
});

const MINUTE = 60_000;

describe('a report writer that a release stopped, or that is slow (30 Dec)', () => {
  const asked = new Date('2026-12-30T10:00:00.000Z');
  const at = (minutes: number): Date => new Date(asked.getTime() + minutes * MINUTE);

  async function handedOver(over: Partial<ResearchJob> = {}) {
    const t = setup({ reportRequestedAt: asked, ...over });
    const job = t.db.jobs.get('job-1') as ResearchJob;
    t.db.jobs.set('job-1', {
      ...job,
      researchPlan: {
        version: 1,
        source: 'CODE',
        language: 'en',
        subQuestions: ['q'],
        queries: [],
        reserve: [],
        languages: ['en'],
        countries: [],
        catalogSites: [],
        scheduled: 0,
        gapRounds: 0,
        handover: {
          requestedAt: asked.toISOString(),
          publishAttempts: 1,
          lastPublishAttemptAt: asked.toISOString(),
          publishedAt: asked.toISOString(),
        },
      } as never,
    });
    return t;
  }

  it('does not end a job whose writer still reports progress when the window passes', async () => {
    const t = await handedOver();
    expect(await t.handover.writerProgress('job-1', 'owner', at(LIMITS.windowMinutes))).toBe(true);

    await t.handover.sweep(at(LIMITS.windowMinutes + 1));

    expect(t.db.jobs.get('job-1')?.status).toBe(ResearchJobStatus.WRITING);
  });

  it('ends a writer that reports for ever at the longest window', async () => {
    const t = await handedOver();
    await t.handover.writerProgress('job-1', 'owner', at(LIMITS.maxWindowMinutes));

    await t.handover.sweep(at(LIMITS.maxWindowMinutes));

    expect(t.db.jobs.get('job-1')?.status).toBe(ResearchJobStatus.COMPLETED_PARTIAL);
  });

  it('asks again for a writer that fell silent, even after every counted send was used', async () => {
    const t = await handedOver();
    await t.handover.writerProgress('job-1', 'owner', at(12));
    const stored = t.db.jobs.get('job-1') as ResearchJob;
    const plan = stored.researchPlan as unknown as { handover: { publishAttempts: number } };
    plan.handover.publishAttempts = LIMITS.publishMax;

    await t.handover.sweep(at(12 + LIMITS.retryMinutes));

    expect(t.published).toHaveBeenCalledTimes(1);
    expect(t.db.jobs.get('job-1')?.status).toBe(ResearchJobStatus.WRITING);
  });

  it('ends a job never heard from at the window, and asks the writer one last time', async () => {
    const t = await handedOver();

    await t.handover.sweep(at(LIMITS.windowMinutes));

    expect(t.db.jobs.get('job-1')?.stopReason).toBe(DeepJobStopReason.REPORT_NOT_WRITTEN);
    expect(t.published).toHaveBeenCalledTimes(1);
    // The late report of that last ask still replaces the source list.
    const late = await t.writeback.apply('job-1', body({ markdown: 'Late [1].' }));
    expect(late.applied).toBe(true);
  });

  describe('a job with an accepted limit', () => {
    const paying = {
      pricePolicyVersion: 2,
      maxCostMicroUsd: 1000n,
      finalizationReserveMicroUsd: 500n,
    };
    const fundingOf = (t: Awaited<ReturnType<typeof handedOver>>) =>
      new DeepReportFundingService(
        t.jobs as never,
        { hold: vi.fn() } as never,
        {} as never,
        { of: vi.fn(async () => ({ inputPer1M: 1, outputPer1M: 1 })) } as never,
        new DeepPlannerLimitsService(),
      );
    const call = {
      userId: 'owner',
      operationId: 'op',
      provider: 'OPENAI',
      model: 'm',
      promptTokens: 1,
      maxOutputTokens: 1,
      minOutputTokens: 1,
    };

    it('gets a last call before it ends: what is written can still be delivered and paid for', async () => {
      const t = await handedOver(paying);

      await t.handover.sweep(at(LIMITS.windowMinutes));

      expect(t.db.jobs.get('job-1')?.status).toBe(ResearchJobStatus.WRITING);
      expect(t.published).toHaveBeenCalledTimes(1);
      // No new model call from here on: the writer sends what it has.
      const funding = fundingOf(t);
      await expect(funding.terms('job-1', { userId: 'owner', models: [] })).resolves.toMatchObject({
        waiting: false,
      });
      await expect(funding.open('job-1', call as never)).resolves.toEqual({
        granted: false,
        refusal: 'NO_ROOM',
      });
      const kept = await t.writeback.apply('job-1', body({ markdown: 'Half [1].', partial: true }));
      expect(kept.applied).toBe(true);
      expect(settleDecisionOf(t.db.jobs.get('job-1') as ResearchJob)?.settlement).toBe('CONSUME');
    });

    it('ends when the last call stays unanswered, and is asked no more', async () => {
      const t = await handedOver(paying);
      await t.handover.sweep(at(LIMITS.windowMinutes));
      await t.handover.writerProgress('job-1', 'owner', at(LIMITS.windowMinutes + 1));

      await t.handover.sweep(at(LIMITS.windowMinutes + LIMITS.retryMinutes - 1));
      expect(t.db.jobs.get('job-1')?.status).toBe(ResearchJobStatus.WRITING);
      await t.handover.sweep(at(LIMITS.windowMinutes + LIMITS.retryMinutes));

      expect(t.db.jobs.get('job-1')?.stopReason).toBe(DeepJobStopReason.REPORT_NOT_WRITTEN);
      expect(t.published).toHaveBeenCalledTimes(1);
    });

    it('is given a last call at the longest window too, also while its writer is alive', async () => {
      const t = await handedOver(paying);
      await t.handover.writerProgress('job-1', 'owner', at(LIMITS.maxWindowMinutes));
      await t.handover.sweep(at(LIMITS.maxWindowMinutes));
      expect(t.db.jobs.get('job-1')?.status).toBe(ResearchJobStatus.WRITING);
      await t.handover.sweep(at(LIMITS.maxWindowMinutes + LIMITS.retryMinutes));
      expect(t.db.jobs.get('job-1')?.status).toBe(ResearchJobStatus.COMPLETED_PARTIAL);
    });
  });

  it("takes no progress from another user's id or for a job that is over", async () => {
    const t = await handedOver();
    expect(await t.handover.writerProgress('job-1', 'intruder')).toBe(false);
    await t.handover.endWithoutReport('job-1');
    expect(await t.handover.writerProgress('job-1', 'owner')).toBe(false);
  });
});
