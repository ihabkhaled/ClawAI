import { Injectable, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { DeepResearchPriceLineKey } from '@claw/shared-types';

import { ResearchSpendService } from '../../governance/services/research-spend.service';
import { totalsOf } from '../../governance/utilities/spend-cost.utility';
import { ResearchMetricsService } from '../../metrics/services/research-metrics.service';
import { ResearchPlatformRepository } from '../../platforms/repositories/research-platform.repository';
import {
  DEEP_JOB_CANCEL_REASONS,
  DEEP_JOB_FAILURE_REASONS,
} from '../constants/deep-research.constants';
import { DEEP_EXHAUSTIVE_AFTER } from '../constants/deep-option.constants';
import { MS_PER_MINUTE, MS_PER_SECOND } from '../constants/deep-planner.constants';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { DeepDisclosureService } from '../services/deep-disclosure.service';
import { DeepReuseService } from '../services/deep-reuse.service';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import { planDocumentOf } from '../utilities/deep-plan-document.utility';
import { queriesBeforeFollowUp } from '../utilities/deep-follow-up-share.utility';
import { DeepJobStep } from '../enums/deep-job-step.enum';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { ResearchJobSourceRepository } from '../repositories/research-job-source.repository';
import { DeepResearchFactsService } from '../services/deep-research-facts.service';
import {
  academicPlatformsOf,
  openSocialPlatformsOf,
  withAcademicHits,
} from '../utilities/deep-job-academic.utility';
import { deepJobBoundsOf } from '../utilities/deep-job-bounds.utility';
import { readDeepDiscoveryTunables } from '../utilities/deep-discovery-tunables.utility';
import { queryCostOf } from '../utilities/deep-job-engines.utility';
import {
  academicRoundIsAffordable,
  backoffDelayMs,
  committedMicroUsdOf,
  DRAINABLE_STOP_REASONS,
  sliceLeaseUntil,
  sliceQueryRoom,
  stopReasonBeforeSlice,
} from '../utilities/deep-job-limits.utility';
import { pausesAtLimit } from '../utilities/deep-job-pause.utility';
import { pausesForOwner } from '../utilities/deep-owner-pause.utility';
import { ownersEndOf, stopReasonOf } from '../utilities/deep-stop-reason.utility';
import { planStateOf, takeQueries } from '../utilities/deep-job-plan-state.utility';
import { refillPlanState } from '../utilities/deep-job-query-planner.utility';
import { plannedQueriesOf, withPlannerQueries } from '../utilities/deep-job-query-spec.utility';
import { sitePlatformsOf } from '../utilities/deep-job-sites.utility';
import { checkpointAfterSearch } from '../utilities/deep-job-search-checkpoint.utility';
import { DeepJobAcademicManager } from './deep-job-academic.manager';
import { DeepJobEnginesManager } from './deep-job-engines.manager';
import { DeepJobFreeSourcesManager } from './deep-job-free-sources.manager';
import { DeepJobSocialManager } from './deep-job-social.manager';
import { DeepJobVideoManager } from './deep-job-video.manager';
import { DeepJobGapsManager } from './deep-job-gaps.manager';
import { DeepJobNotesManager } from './deep-job-notes.manager';
import { DeepJobOptionsManager } from './deep-job-options.manager';
import { DeepJobPagesManager } from './deep-job-pages.manager';
import { DeepJobPlannerManager } from './deep-job-planner.manager';
import { DeepJobSearchManager } from './deep-job-search.manager';
import type { ResearchJob } from '../../../generated/prisma';
import type { SpendScope } from '../../governance/types/research-governance.types';
import type { DeepJobEngine, DeepJobSliceRules } from '../types/deep-discovery.types';
import type {
  DeepJobAcademicFound,
  DeepJobSearchStage,
  DeepJobSliceContext,
  DeepJobStepResult,
  DeepWorkerLimits,
} from '../types/deep-research.types';

/**
 * One bounded slice of a job: check every bound, charge the queries, search every engine, record, read pages (the
 * fair selection, with replacements), record. When searching is over the job reads what it found before it ends.
 * Everything the next slice needs is in the database, so any worker can run it.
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
    private readonly engines: DeepJobEnginesManager,
    private readonly social: DeepJobSocialManager,
    private readonly planner: DeepJobPlannerManager,
    private readonly notes: DeepJobNotesManager,
    private readonly gaps: DeepJobGapsManager,
    private readonly evidence: ResearchJobEvidenceRepository,
    private readonly plannerLimits: DeepPlannerLimitsService,
    @Optional() private readonly reader?: CachedSettingsReader,
    @Optional() private readonly metrics?: ResearchMetricsService,
    @Optional() private readonly freeSources?: DeepJobFreeSourcesManager,
    @Optional() private readonly options?: DeepJobOptionsManager,
    @Optional() private readonly disclosure?: DeepDisclosureService,
    @Optional() private readonly reuse?: DeepReuseService,
    @Optional() private readonly video?: DeepJobVideoManager,
  ) {}

  async run(context: DeepJobSliceContext): Promise<DeepJobStepResult> {
    // Between two slices, so every call already paid for is booked and nothing new is sent.
    const sized = deepJobBoundsOf(context.job, readDeepDiscoveryTunables(this.reader));
    if (pausesForOwner(context.job, { ...context, bounds: sized })) {
      return { step: DeepJobStep.PAUSE_FOR_OWNER, job: context.job };
    }
    // Before anything this slice could send out. A record that cannot be read throws, and nothing is sent.
    if (!(await this.consentHolds(context.job))) {
      return this.consentMissing(context.job);
    }
    const result = await this.step(context);
    if (result.step !== DeepJobStep.STOP) {
      return result;
    }
    // Asked again before the hand-over to the report writer: consent may have been withdrawn while the slice ran.
    if (!(await this.consentHolds(result.job))) {
      return this.consentMissing(result.job);
    }
    const bounds = deepJobBoundsOf(result.job, readDeepDiscoveryTunables(this.reader));
    return pausesAtLimit(result.job, result.reason, { ...context, bounds })
      ? { step: DeepJobStep.PAUSE, job: result.job }
      : this.conclude(context, result);
  }

  private async consentHolds(job: DeepJobSliceContext['job']): Promise<boolean> {
    return (await this.disclosure?.mayDispatch(job)) ?? true;
  }

  private consentMissing(job: DeepJobSliceContext['job']): DeepJobStepResult {
    return { step: DeepJobStep.STOP, job, reason: DeepJobStopReason.CONSENT_MISSING };
  }

  private async step(context: DeepJobSliceContext): Promise<DeepJobStepResult> {
    const { job } = context;
    const tunables = readDeepDiscoveryTunables(this.reader);
    const sized = deepJobBoundsOf(job, tunables);
    // The job's own work stops at its own share: the money of an added option is not its to spend.
    const bounds = (await this.options?.ownWorkBounds(job, sized)) ?? sized;
    const maxQueries = queriesBeforeFollowUp(
      bounds.maxQueries,
      planDocumentOf(job.researchPlan),
      this.plannerLimits.current(),
    );
    const rules: DeepJobSliceRules = { tunables, bounds: { ...bounds, maxQueries } };
    const bound = stopReasonBeforeSlice(
      job,
      context.settings,
      Date.now(),
      rules.bounds,
      context.limits,
    );
    if (bound !== null) {
      // "Finish now" reads nothing more; every other end may still read the pages it found.
      return job.finishReason === null
        ? this.endOrDrain(context, rules, job, bound)
        : { step: DeepJobStep.STOP, job, reason: bound };
    }
    const gate = await this.planGate(job, context.limits.planRetryMs);
    if (gate !== null) {
      return gate;
    }
    // Stage PLANNING: once per job, before its first search.
    const planned = await this.planner.ensure(context);
    if (planned === null) {
      return { step: DeepJobStep.LOST };
    }
    const plannedContext = { ...context, job: planned };
    // The plan may be new in this slice: hold back the follow-up share from the first search on.
    const searchRules: DeepJobSliceRules = {
      tunables,
      bounds: {
        ...bounds,
        maxQueries: queriesBeforeFollowUp(
          bounds.maxQueries,
          planDocumentOf(planned.researchPlan),
          this.plannerLimits.current(),
        ),
      },
    };
    const languages = await this.options?.turn(plannedContext, searchRules, [
      DeepResearchPriceLineKey.EXTRA_LANGUAGES,
    ]);
    if (languages !== undefined && languages !== null) {
      return languages;
    }
    const engines = await this.engines.enginesFor(context.prices);
    const queryCost = queryCostOf(engines, tunables.pagesPerQuery);
    const room = sliceQueryRoom(planned, queryCost, searchRules.bounds, context.limits);
    return room === 0
      ? this.endOrDrain(plannedContext, searchRules, planned, DeepJobStopReason.COST_CAP)
      : this.searchThenRead(plannedContext, searchRules, { engines, queryCost }, room);
  }

  /**
   * A job whose searching is over keeps reading the pages it found (one batch per slice) and ends only when none is
   * left to read, the page cap is reached or the page allowance is used. Other reasons end it at once.
   */
  private async endOrDrain(
    context: DeepJobSliceContext,
    rules: DeepJobSliceRules,
    job: ResearchJob,
    reason: DeepJobStopReason,
  ): Promise<DeepJobStepResult> {
    if (!DRAINABLE_STOP_REASONS.has(reason)) {
      return { step: DeepJobStep.STOP, job, reason };
    }
    const deeper = DEEP_EXHAUSTIVE_AFTER.has(reason)
      ? await this.options?.turn({ ...context, job, startedAt: Date.now() }, rules, [
          DeepResearchPriceLineKey.EXTRA_LANGUAGES,
          DeepResearchPriceLineKey.EXHAUSTIVE_SEARCH,
        ])
      : undefined;
    if (deeper !== undefined && deeper !== null) {
      return deeper;
    }
    const read = await this.pages.run(
      { ...context, job, startedAt: Date.now() },
      { ...rules, draining: true },
    );
    if (read.job === null) {
      return { step: DeepJobStep.LOST };
    }
    const stop = read.stop ?? (read.idle === true ? reason : null);
    if (stop === null) {
      return { step: DeepJobStep.CONTINUE, job: read.job };
    }
    const video = await this.video?.turn(
      { ...context, job: read.job, startedAt: Date.now() },
      stop,
    );
    return video ?? { step: DeepJobStep.STOP, job: read.job, reason: stop };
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
    if (job.finishReason !== null) {
      return { step: DeepJobStep.STOP, job, reason: stopReasonOf(job.finishReason) };
    }
    const plan = planDocumentOf(job.researchPlan);
    const timeMs =
      deepJobBoundsOf(job, readDeepDiscoveryTunables(this.reader)).maxMinutes * MS_PER_MINUTE;
    const lease: { endedBy: DeepJobStopReason | null } = { endedBy: null };
    const keepLease = async (): Promise<boolean> => {
      const held = await this.jobs.heartbeat(job.id, leaseToken, sliceLeaseUntil(context));
      lease.endedBy = held === null ? null : ownersEndOf(held);
      return held !== null && lease.endedBy === null;
    };
    await this.evidence.saveStage(job.id, leaseToken, 'NOTES');
    // The notes run inside what is left of the job's time plus a small grace, never the whole stage budget after the cap.
    const notesSeconds = Math.min(
      limits.notesStageSeconds,
      Math.max(0, Math.floor((timeMs - job.activeMs) / MS_PER_SECOND)) +
        limits.notesTimeGraceSeconds,
    );
    const notesStartedAt = Date.now();
    const notes = await this.notes.run(
      job,
      leaseToken,
      plan?.subQuestions ?? job.questions,
      { ...limits, notesStageSeconds: notesSeconds },
      keepLease,
    );
    await this.countTime(context, job.id, notesStartedAt);
    if (lease.endedBy !== null) {
      return { step: DeepJobStep.STOP, job, reason: lease.endedBy };
    }
    if (notes.lost) {
      return { step: DeepJobStep.LOST };
    }
    const fresh = (await this.jobs.findById(job.id)) ?? job;
    const searchedOut = this.isSearchedOut(fresh, reason);
    // A job that has used its time never starts another gap round: the time cap holds across the whole job.
    const mayLookForGaps = searchedOut && plan !== null && fresh.activeMs < timeMs;
    const gapsStartedAt = Date.now();
    const gapped = mayLookForGaps
      ? await this.gaps.round(fresh, leaseToken, plan, limits, keepLease)
      : null;
    if (mayLookForGaps) {
      await this.countTime(context, job.id, gapsStartedAt);
    }
    return gapped === null
      ? { step: DeepJobStep.STOP, job: fresh, reason }
      : { step: DeepJobStep.CONTINUE, job: gapped };
  }

  /**
   * The searches ran out. A query cap reached with searches still unused is the held-back follow-up share, not the
   * job's own cap, so it counts too.
   */
  private isSearchedOut(job: ResearchJob, reason: DeepJobStopReason): boolean {
    if (reason === DeepJobStopReason.QUERY_CAP) {
      const bounds = deepJobBoundsOf(job, readDeepDiscoveryTunables(this.reader));
      return job.queriesUsed < bounds.maxQueries;
    }
    return reason === DeepJobStopReason.NO_NEW_QUERIES || reason === DeepJobStopReason.SATURATED;
  }

  /** Adds the time one concluding step took to the job's working time, so notes and gaps count against its limit. */
  private async countTime(
    context: DeepJobSliceContext,
    jobId: string,
    startedAt: number,
  ): Promise<void> {
    await this.jobs.checkpoint({
      jobId,
      leaseToken: context.leaseToken,
      leaseUntil: sliceLeaseUntil(context),
      add: { activeMs: Math.max(0, Date.now() - startedAt) },
    });
  }

  /**
   * The owner's plan must still be readable. A job that was admitted keeps running whatever the plan says
   * now: auth-service already held its count and price at the start (ADR-307), so a downgrade cannot strand it.
   */
  private async planGate(job: ResearchJob, planRetryMs: number): Promise<DeepJobStepResult | null> {
    const facts = await this.facts.of(job.userId);
    return facts.readable ? null : { step: DeepJobStep.BACKOFF, job, delayMs: planRetryMs };
  }

  private async searchThenRead(
    context: DeepJobSliceContext,
    rules: DeepJobSliceRules,
    discovery: { engines: DeepJobEngine[]; queryCost: number },
    room: number,
  ): Promise<DeepJobStepResult> {
    const stage = await this.charge(context, rules, discovery, room);
    if (stage.result !== null) {
      return stage.result;
    }
    const searched = await this.search(stage, rules, discovery.engines);
    if (searched === null) {
      return { step: DeepJobStep.LOST };
    }
    if (searched.stop !== null) {
      return this.endOrDrain(context, rules, searched.job, searched.stop);
    }
    const read = await this.pages.run(
      { ...context, job: searched.job, startedAt: Date.now() },
      { ...rules, draining: false },
    );
    if (read.job === null) {
      return { step: DeepJobStep.LOST };
    }
    if (read.stop !== null) {
      return { step: DeepJobStep.STOP, job: read.job, reason: read.stop };
    }
    return this.next(read.job, searched.rateLimited, context.limits);
  }

  /** Picks the next queries (the planner's first, then code-written ones) and charges them. */
  private async charge(
    context: DeepJobSliceContext,
    rules: DeepJobSliceRules,
    discovery: { queryCost: number },
    room: number,
  ): Promise<DeepJobSearchStage> {
    const { job } = context;
    const [briefs, platforms] = await Promise.all([
      this.sources.briefs(job.id, rules.bounds.maxLinks),
      this.platforms.findEnabled(),
    ]);
    // The planner's queries go first; the code-written ones refill the queue and are the fallback.
    const seeded = withPlannerQueries(
      planStateOf(job.planState),
      plannedQueriesOf(job.researchPlan),
    );
    const refilled = refillPlanState({
      state: seeded,
      seeds: { topic: job.topic, questions: job.questions },
      titles: briefs,
      sites: sitePlatformsOf(platforms),
      limits: context.limits,
    });
    // Once per job, in place of one web search, when the cap leaves room for both.
    const due =
      !refilled.academicAsked &&
      room > 1 &&
      academicRoundIsAffordable(
        job,
        context.prices,
        { queries: room - 1, queryCostMicroUsd: discovery.queryCost },
        rules.bounds,
      );
    const academic = due
      ? [...academicPlatformsOf(platforms), ...openSocialPlatformsOf(platforms)]
      : [];
    const rounds = academic.length > 0 ? 1 : 0;
    const { state: queued, taken } = takeQueries(refilled, room - rounds);
    const { socialFollowUp, ...state } = queued;
    if (taken.length === 0) {
      const reason = DeepJobStopReason.NO_NEW_QUERIES;
      return { result: await this.endOrDrain(context, rules, job, reason) };
    }
    const charged = await this.jobs.checkpoint({
      jobId: job.id,
      leaseToken: context.leaseToken,
      leaseUntil: sliceLeaseUntil(context),
      planState: {
        ...state,
        academicAsked: state.academicAsked || rounds > 0,
        socialAsked: true,
      },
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
          social: !state.socialAsked,
          socialFollowUp: state.socialAsked ? (socialFollowUp ?? null) : null,
          seedHosts: [...new Set(briefs.map((brief) => brief.host))],
        };
  }

  /** The searches, then one checkpoint that gives back whatever was never sent. */
  private async search(
    stage: Extract<DeepJobSearchStage, { result: null }>,
    rules: DeepJobSliceRules,
    engines: readonly DeepJobEngine[],
  ): Promise<{ job: ResearchJob; stop: DeepJobStopReason | null; rateLimited: boolean } | null> {
    const { context } = stage;
    const scope: SpendScope = { userId: context.job.userId, tally: [], closed: false };
    const planState = planStateOf(context.job.planState);
    const moneyLeft = (): number | null =>
      rules.bounds.maxCostMicroUsd === null
        ? null
        : rules.bounds.maxCostMicroUsd -
          committedMicroUsdOf(context.job) -
          totalsOf(scope.tally, context.prices).costMicroUsd;
    const [phase, found, social, freeHits, reused] = await this.spend.runInScope(
      scope,
      async () => {
        // Vendor spend counts inside the job's cap, so the social round runs first and the searches see what it cost.
        const vendor: DeepJobAcademicFound =
          stage.social || stage.socialFollowUp !== null
            ? await this.social.run(context.job, moneyLeft(), stage.socialFollowUp)
            : { hits: [], providersUsed: [] };
        const [searched, academic, freeFound, reusedFound] = await Promise.all([
          this.searches.run(context, {
            queries: stage.taken,
            meta: planState.meta ?? {},
            knownKeys: stage.knownKeys,
            knownHosts: new Set(stage.seedHosts),
            engines,
            tunables: rules.tunables,
            maxMinutes: rules.bounds.maxMinutes,
            moneyLeft,
          }),
          this.academic.run(context.job, stage.academic),
          this.freeSources?.run({
            queries: stage.taken,
            meta: planState.meta ?? {},
            seedHosts: stage.seedHosts,
          }) ?? { hits: [], providersUsed: [] },
          // Once per job, at its first search: addresses an equal job opened (`research.deepReuse.enabled`).
          // A job with its own language or date choice does not take another job's addresses.
          (stage.social && planState.scope === undefined
            ? this.reuse?.find(context.job)
            : undefined) ?? {
            hits: [],
            providersUsed: [],
          },
        ]);
        return [searched, academic, vendor, freeFound, reusedFound] as const;
      },
    );
    scope.closed = true;
    if (phase.lost) {
      return null;
    }
    const totals = totalsOf(scope.tally, context.prices);
    const job = await this.jobs.checkpoint(
      checkpointAfterSearch(
        context,
        withAcademicHits(
          withAcademicHits(withAcademicHits(withAcademicHits(phase, found), social), freeHits),
          reused,
        ),
        totals,
        rules.bounds.maxLinks,
        social.vendorCostMicroUsd ?? 0,
      ),
    );
    this.metrics?.recordDeepSearches(
      phase.requestsAnswered,
      phase.requestsSent - phase.requestsAnswered,
    );
    return job === null ? null : { job, stop: phase.stop, rateLimited: phase.rateLimited };
  }

  private next(
    job: ResearchJob,
    rateLimited: boolean,
    limits: DeepWorkerLimits,
  ): DeepJobStepResult {
    const failing = job.consecutiveFailures >= limits.failuresBeforeBackoff;
    return rateLimited || failing
      ? {
          step: DeepJobStep.BACKOFF,
          job,
          delayMs: backoffDelayMs(Math.max(1, job.consecutiveFailures), limits),
        }
      : { step: DeepJobStep.CONTINUE, job };
  }
}
