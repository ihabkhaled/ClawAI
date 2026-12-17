import { Injectable } from '@nestjs/common';

import { ResearchSpendService } from '../../governance/services/research-spend.service';
import { totalsOf } from '../../governance/utilities/spend-cost.utility';
import { ResearchPlatformRepository } from '../../platforms/repositories/research-platform.repository';
import {
  DEEP_JOB_CANCEL_REASONS,
  DEEP_JOB_FAILURE_REASONS,
  DEEP_JOB_FAILURES_BEFORE_BACKOFF,
  DEEP_JOB_PLAN_RETRY_MS,
} from '../constants/deep-research.constants';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import { planDocumentOf } from '../utilities/deep-plan-document.utility';
import { DeepJobStep } from '../enums/deep-job-step.enum';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { ResearchJobSourceRepository } from '../repositories/research-job-source.repository';
import { DeepResearchFactsService } from '../services/deep-research-facts.service';
import { academicPlatformsOf, withAcademicHits } from '../utilities/deep-job-academic.utility';
import {
  academicRoundIsAffordable,
  backoffDelayMs,
  sliceLeaseUntil,
  sliceQueryRoom,
  stopReasonBeforeSlice,
} from '../utilities/deep-job-limits.utility';
import { planStateOf, takeQueries } from '../utilities/deep-job-plan-state.utility';
import { refillPlanState } from '../utilities/deep-job-query-planner.utility';
import { sitePlatformsOf } from '../utilities/deep-job-sites.utility';
import { checkpointAfterSearch } from '../utilities/deep-job-search-checkpoint.utility';
import { DeepJobAcademicManager } from './deep-job-academic.manager';
import { DeepJobGapsManager } from './deep-job-gaps.manager';
import { DeepJobNotesManager } from './deep-job-notes.manager';
import { DeepJobPagesManager } from './deep-job-pages.manager';
import { DeepJobPlannerManager } from './deep-job-planner.manager';
import { DeepJobSearchManager } from './deep-job-search.manager';
import type { ResearchJob } from '../../../generated/prisma';
import type { SpendScope } from '../../governance/types/research-governance.types';
import type {
  DeepJobSearchStage,
  DeepJobSliceContext,
  DeepJobStepResult,
  DeepWorkerLimits,
} from '../types/deep-research.types';

/**
 * One bounded slice of a job: check every bound, charge the queries, search,
 * record, read pages, record. Everything the next slice needs is in the database,
 * so any worker can run it.
 */
@Injectable()
export class DeepJobSliceManager {
  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly sources: ResearchJobSourceRepository,
    private readonly platforms: ResearchPlatformRepository,
    private readonly facts: DeepResearchFactsService,
    private readonly searches: DeepJobSearchManager,
    private readonly pages: DeepJobPagesManager,
    private readonly spend: ResearchSpendService,
    private readonly academic: DeepJobAcademicManager,
    private readonly planner: DeepJobPlannerManager,
    private readonly notes: DeepJobNotesManager,
    private readonly gaps: DeepJobGapsManager,
    private readonly evidence: ResearchJobEvidenceRepository,
    private readonly plannerLimits: DeepPlannerLimitsService,
  ) {}

  async run(context: DeepJobSliceContext): Promise<DeepJobStepResult> {
    const result = await this.step(context);
    return result.step === DeepJobStep.STOP ? this.conclude(context, result) : result;
  }

  private async step(context: DeepJobSliceContext): Promise<DeepJobStepResult> {
    const { job } = context;
    const bound = stopReasonBeforeSlice(job, context.settings, Date.now());
    if (bound !== null) {
      return { step: DeepJobStep.STOP, job, reason: bound };
    }
    const gate = await this.planGate(job);
    if (gate !== null) {
      return gate;
    }
    // Stage PLANNING: once per job, before its first search.
    const planned = await this.planner.ensure(context);
    if (planned === null) {
      return { step: DeepJobStep.LOST };
    }
    const plannedContext = { ...context, job: planned };
    const room = sliceQueryRoom(planned, context.prices);
    return room === 0
      ? { step: DeepJobStep.STOP, job: planned, reason: DeepJobStopReason.COST_CAP }
      : this.searchThenRead(plannedContext, room);
  }

  /**
   * A job that ends on its own terms (not cancelled, not failed) studies its pages first (stage NOTES) and, when its
   * searches simply ran out, looks for sub-questions with weak evidence (stage GAPS) and searches again, a bounded
   * number of rounds. Every step skips itself on an empty model role, a spent budget or a failure; none can fail the job.
   */
  private async conclude(
    context: DeepJobSliceContext,
    stop: Extract<DeepJobStepResult, { step: DeepJobStep.STOP }>,
  ): Promise<DeepJobStepResult> {
    const { reason } = stop;
    if (DEEP_JOB_CANCEL_REASONS.has(reason) || DEEP_JOB_FAILURE_REASONS.has(reason)) {
      return stop;
    }
    const limits = this.plannerLimits.current();
    const { leaseToken } = context;
    const job = (await this.jobs.findById(stop.job.id)) ?? stop.job;
    const plan = planDocumentOf(job.researchPlan);
    let cancelled = false;
    const keepLease = async (): Promise<boolean> => {
      const held = await this.jobs.heartbeat(job.id, leaseToken, sliceLeaseUntil(context));
      cancelled = held?.cancelRequested === true;
      return held !== null && !cancelled;
    };
    await this.evidence.saveStage(job.id, leaseToken, 'NOTES');
    const notes = await this.notes.run(
      job,
      leaseToken,
      plan?.subQuestions ?? job.questions,
      limits,
      keepLease,
    );
    if (cancelled) {
      return { step: DeepJobStep.STOP, job, reason: DeepJobStopReason.CANCELLED_BY_USER };
    }
    if (notes.lost) {
      return { step: DeepJobStep.LOST };
    }
    const fresh = (await this.jobs.findById(job.id)) ?? job;
    const searchedOut =
      reason === DeepJobStopReason.NO_NEW_QUERIES || reason === DeepJobStopReason.SATURATED;
    const gapped =
      searchedOut && plan !== null ? await this.gaps.round(fresh, leaseToken, plan, limits) : null;
    return gapped === null
      ? { step: DeepJobStep.STOP, job: fresh, reason }
      : { step: DeepJobStep.CONTINUE, job: gapped };
  }

  /**
   * The owner's plan must still be readable. A job that was admitted keeps running whatever the plan says
   * now: auth-service already held its count and price at the start (ADR-307), so a downgrade cannot strand it.
   */
  private async planGate(job: ResearchJob): Promise<DeepJobStepResult | null> {
    const facts = await this.facts.of(job.userId);
    return facts.readable
      ? null
      : { step: DeepJobStep.BACKOFF, job, delayMs: DEEP_JOB_PLAN_RETRY_MS };
  }

  private async searchThenRead(
    context: DeepJobSliceContext,
    room: number,
  ): Promise<DeepJobStepResult> {
    const stage = await this.charge(context, room);
    if (stage.result !== null) {
      return stage.result;
    }
    const searched = await this.search(stage);
    if (searched === null) {
      return { step: DeepJobStep.LOST };
    }
    if (searched.stop !== null) {
      return { step: DeepJobStep.STOP, job: searched.job, reason: searched.stop };
    }
    const read = await this.pages.run({ ...context, job: searched.job, startedAt: Date.now() });
    if (read.job === null) {
      return { step: DeepJobStep.LOST };
    }
    if (read.stop !== null) {
      return { step: DeepJobStep.STOP, job: read.job, reason: read.stop };
    }
    return this.next(read.job, searched.rateLimited, context.limits);
  }

  /** Picks the next queries (refilling the queue from what was found) and charges them. */
  private async charge(context: DeepJobSliceContext, room: number): Promise<DeepJobSearchStage> {
    const { job } = context;
    const [briefs, platforms] = await Promise.all([
      this.sources.briefs(job.id),
      this.platforms.findEnabled(),
    ]);
    const refilled = refillPlanState({
      state: planStateOf(job.planState),
      seeds: { topic: job.topic, questions: job.questions },
      titles: briefs,
      sites: sitePlatformsOf(platforms),
    });
    // Once per job, in place of one web search, when the cap leaves room for both.
    const due =
      !refilled.academicAsked &&
      room > 1 &&
      academicRoundIsAffordable(job, context.prices, room - 1);
    const academic = due ? academicPlatformsOf(platforms) : [];
    const rounds = academic.length > 0 ? 1 : 0;
    const { state, taken } = takeQueries(refilled, room - rounds);
    if (taken.length === 0) {
      const reason = DeepJobStopReason.NO_NEW_QUERIES;
      return { result: { step: DeepJobStep.STOP, job, reason } };
    }
    const charged = await this.jobs.checkpoint({
      jobId: job.id,
      leaseToken: context.leaseToken,
      leaseUntil: sliceLeaseUntil(context),
      planState: { ...state, academicAsked: state.academicAsked || rounds > 0 },
      add: { queriesUsed: taken.length + rounds, slices: 1 },
    });
    return charged === null
      ? { result: { step: DeepJobStep.LOST } }
      : {
          result: null,
          context: { ...context, job: charged },
          taken,
          knownKeys: new Set(briefs.map((brief) => brief.canonicalKey)),
          academic,
        };
  }

  /** The searches, then one checkpoint that gives back whatever was never sent. */
  private async search(
    stage: Extract<DeepJobSearchStage, { result: null }>,
  ): Promise<{ job: ResearchJob; stop: DeepJobStopReason | null; rateLimited: boolean } | null> {
    const { context } = stage;
    const scope: SpendScope = { userId: context.job.userId, tally: [], closed: false };
    const [phase, found] = await this.spend.runInScope(scope, () =>
      Promise.all([
        this.searches.run(context, stage.taken, stage.knownKeys),
        this.academic.run(context.job, stage.academic),
      ]),
    );
    scope.closed = true;
    if (phase.lost) {
      return null;
    }
    const totals = totalsOf(scope.tally, context.prices);
    const job = await this.jobs.checkpoint(
      checkpointAfterSearch(context, withAcademicHits(phase, found), totals),
    );
    return job === null ? null : { job, stop: phase.stop, rateLimited: phase.rateLimited };
  }

  private next(
    job: ResearchJob,
    rateLimited: boolean,
    limits: DeepWorkerLimits,
  ): DeepJobStepResult {
    const failing = job.consecutiveFailures >= DEEP_JOB_FAILURES_BEFORE_BACKOFF;
    return rateLimited || failing
      ? {
          step: DeepJobStep.BACKOFF,
          job,
          delayMs: backoffDelayMs(Math.max(1, job.consecutiveFailures), limits),
        }
      : { step: DeepJobStep.CONTINUE, job };
  }
}
