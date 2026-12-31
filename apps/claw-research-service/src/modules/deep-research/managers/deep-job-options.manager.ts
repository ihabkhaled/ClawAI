import { Injectable, Logger } from '@nestjs/common';
import { DeepResearchPriceLineKey } from '@claw/shared-types';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { sha256Hex } from '../../../common/utilities/hash.utility';
import type { ResearchJob } from '../../../generated/prisma';
import { ResearchSpendService } from '../../governance/services/research-spend.service';
import type { SpendScope } from '../../governance/types/research-governance.types';
import { totalsOf } from '../../governance/utilities/spend-cost.utility';
import { ResearchPlatformRepository } from '../../platforms/repositories/research-platform.repository';
import type { DeepSearchOptionKey } from '../constants/deep-option.constants';
import { DEEP_PLANNER_ROLE } from '../constants/deep-planner.constants';
import { DeepJobStep } from '../enums/deep-job-step.enum';
import { ResearchJobChargeRepository } from '../repositories/research-job-charge.repository';
import { ResearchJobSourceRepository } from '../repositories/research-job-source.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepJobLedgerService } from '../services/deep-job-ledger.service';
import { DeepModelCallService } from '../services/deep-model-call.service';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import type {
  DeepJobBounds,
  DeepJobEngine,
  DeepJobSliceRules,
} from '../types/deep-discovery.types';
import type { DeepJobOptionUnit, DeepOptionLanguageAsk } from '../types/deep-job-option.types';
import type {
  DeepJobPlanState,
  DeepJobSearchPhase,
  DeepJobSliceContext,
  DeepJobSourceBrief,
  DeepJobStepResult,
} from '../types/deep-research.types';
import {
  backoffDelayMs,
  committedMicroUsdOf,
  sliceLeaseUntil,
} from '../utilities/deep-job-limits.utility';
import { optionCapsOf } from '../utilities/deep-job-money.utility';
import { planStateOf } from '../utilities/deep-job-plan-state.utility';
import { checkpointAfterOptionSearch } from '../utilities/deep-job-search-checkpoint.utility';
import { sitePlatformsOf } from '../utilities/deep-job-sites.utility';
import {
  exhaustiveRoundOf,
  languageQueriesOf,
  optionWorkOf,
  ownWorkBoundsOf,
  plannedUnitsOf,
  unitMetaOf,
  withUnits,
} from '../utilities/deep-option-work.utility';
import { planDocumentOf } from '../utilities/deep-plan-document.utility';
import { languagesPrompt } from '../utilities/deep-plan-prompt.utility';
import { renewSliceLease } from '../utilities/deep-slice-lease.utility';
import { DeepJobEnginesManager } from './deep-job-engines.manager';
import { DeepJobSearchManager } from './deep-job-search.manager';

/**
 * The searches of the options a person added, each paid from its own price line and stopped at its own cap. A turn is
 * a slice of its own: it never spends the job's share, and an option that fails never ends the job. A job without
 * options is never touched.
 */
@Injectable()
export class DeepJobOptionsManager {
  private readonly logger = new Logger(DeepJobOptionsManager.name);

  constructor(
    private readonly charges: ResearchJobChargeRepository,
    private readonly ledger: DeepJobLedgerService,
    private readonly jobs: ResearchJobRepository,
    private readonly sources: ResearchJobSourceRepository,
    private readonly platforms: ResearchPlatformRepository,
    private readonly engines: DeepJobEnginesManager,
    private readonly searches: DeepJobSearchManager,
    private readonly models: DeepModelCallService,
    private readonly plannerLimits: DeepPlannerLimitsService,
    private readonly spend: ResearchSpendService,
  ) {}

  /** What the job's own work may use of `bounds`: the options' money is left out. Read once per slice. */
  async ownWorkBounds(job: ResearchJob, bounds: DeepJobBounds): Promise<DeepJobBounds> {
    const caps = this.capsOf(job);
    return caps.size === 0
      ? bounds
      : ownWorkBoundsOf(bounds, caps, await this.charges.optionUsageOf(job.id));
  }

  /** Runs one slice of the first of these options with work left; null when none has any and the job goes on. */
  async turn(
    context: DeepJobSliceContext,
    rules: DeepJobSliceRules,
    keys: readonly DeepSearchOptionKey[],
  ): Promise<DeepJobStepResult | null> {
    const caps = this.capsOf(context.job);
    const state = planStateOf(context.job.planState);
    const key = keys.find(
      (option) =>
        caps.has(option) &&
        !optionWorkOf(state, option).ended &&
        plannedUnitsOf(context.job.optionCaps, option) > 0,
    );
    if (key === undefined) {
      return null;
    }
    const engines = (await this.engines.enginesFor(context.prices)).filter(({ priced }) => priced);
    return engines.length === 0 ? null : this.work(context, rules, key, engines);
  }

  private capsOf(job: ResearchJob): Map<string, bigint> {
    return this.ledger.appliesTo(job) ? optionCapsOf(job.optionCaps) : new Map<string, bigint>();
  }

  private async work(
    context: DeepJobSliceContext,
    rules: DeepJobSliceRules,
    key: DeepSearchOptionKey,
    engines: readonly DeepJobEngine[],
  ): Promise<DeepJobStepResult> {
    const briefs = await this.sources.briefs(context.job.id, rules.bounds.maxLinks);
    const job = await this.withWork(context, key, briefs);
    if (job === null) {
      return { step: DeepJobStep.LOST };
    }
    const unit = optionWorkOf(planStateOf(job.planState), key).units.at(0);
    return unit === undefined
      ? { step: DeepJobStep.CONTINUE, job }
      : this.search({ ...context, job }, rules, { key, engines, unit, briefs });
  }

  /** The job with the option's next searches scheduled, saved before the first is sent. Null = the lease is lost. */
  private async withWork(
    context: DeepJobSliceContext,
    key: DeepSearchOptionKey,
    briefs: readonly DeepJobSourceBrief[],
  ): Promise<ResearchJob | null> {
    const { job } = context;
    const state = planStateOf(job.planState);
    const work = optionWorkOf(state, key);
    if (work.units.length > 0) {
      return job;
    }
    const planned = plannedUnitsOf(job.optionCaps, key);
    let planState = withUnits(state, key, []);
    if (key === DeepResearchPriceLineKey.EXTRA_LANGUAGES && work.started === 0) {
      planState = withUnits(state, key, await this.languageQueries(context, state, planned));
    }
    if (key === DeepResearchPriceLineKey.EXHAUSTIVE_SEARCH && work.started < planned) {
      planState = await this.withRound(context, state, briefs);
    }
    return this.jobs.checkpoint({
      jobId: job.id,
      leaseToken: context.leaseToken,
      leaseUntil: sliceLeaseUntil(context),
      planState,
      add: {},
    });
  }

  private async withRound(
    context: DeepJobSliceContext,
    state: DeepJobPlanState,
    titles: readonly DeepJobSourceBrief[],
  ): Promise<DeepJobPlanState> {
    const { job, limits } = context;
    const round = exhaustiveRoundOf({
      state,
      topic: job.topic,
      questions: [...job.questions, ...(planDocumentOf(job.researchPlan)?.subQuestions ?? [])],
      titles,
      sites: sitePlatformsOf(await this.platforms.findEnabled()),
      queries: this.plannerLimits.current().optionQueriesPerRound,
      termMinHosts: limits.termMinHosts,
    });
    const units = round.queries.length === 0 ? [] : [round.queries];
    return withUnits(round.state, DeepResearchPriceLineKey.EXHAUSTIVE_SEARCH, units);
  }

  /**
   * The searches in other languages, written by the planner model on the option's own line. Without a model there are
   * none: the topic in its own words is not a search in another language, so nothing runs and nothing is charged.
   */
  private async languageQueries(
    context: DeepJobSliceContext,
    state: DeepJobPlanState,
    languages: number,
  ): Promise<Array<DeepJobOptionUnit['queries']>> {
    const job = { ...context.job, leaseToken: context.leaseToken };
    const limits = this.plannerLimits.current();
    if (!limits.plannerEnabled) {
      return [];
    }
    const covered = planDocumentOf(job.researchPlan)?.languages ?? job.languages;
    const ask: DeepOptionLanguageAsk = {
      covered,
      wanted: job.languages.filter((language) => !covered.includes(language)),
      languages,
      queriesPerLanguage: limits.optionQueriesPerLanguage,
    };
    try {
      // This turn can follow a plan that used up most of the lease.
      const session = (await renewSliceLease(this.jobs, context))
        ? await this.models.open(job, DEEP_PLANNER_ROLE, limits.planCallTimeoutMs)
        : null;
      if (
        session === null ||
        !(await renewSliceLease(this.jobs, context, limits.planCallTimeoutMs))
      ) {
        return [];
      }
      // Fixed per job, so a restarted worker repeats the call's id and not its payment.
      const nonce = sha256Hex(`${job.id}:${DeepResearchPriceLineKey.EXTRA_LANGUAGES}`).slice(0, 32);
      const reply = await this.models.call(
        job,
        session,
        {
          ...languagesPrompt(job, ask, nonce),
          maxOutputTokens: limits.planMaxOutputTokens,
          timeoutMs: limits.planCallTimeoutMs,
          lineKey: DeepResearchPriceLineKey.EXTRA_LANGUAGES,
        },
        limits,
      );
      return languageQueriesOf(reply?.content ?? '', ask, state, limits);
    } catch (error) {
      this.logger.warn(
        `research.deep languages failed job=${job.id}: ${describeErrorForLog(error)}`,
      );
      return [];
    }
  }

  private async search(
    context: DeepJobSliceContext,
    rules: DeepJobSliceRules,
    turn: {
      key: DeepSearchOptionKey;
      engines: readonly DeepJobEngine[];
      unit: DeepJobOptionUnit;
      briefs: readonly DeepJobSourceBrief[];
    },
  ): Promise<DeepJobStepResult> {
    const { job, limits, prices } = context;
    const { key, unit } = turn;
    const queries = unit.queries.slice(0, limits.sliceQueries).map(({ query }) => query);
    const cap = this.capsOf(job).get(key) ?? 0n;
    const left = Number(cap - ((await this.charges.optionUsageOf(job.id)).get(key) ?? 0n));
    const scope: SpendScope = { userId: job.userId, tally: [], closed: false };
    const phase = await this.spend.runInScope(scope, () =>
      this.searches.run(
        // The failures of an option are its own: they never count toward ending the job.
        { ...context, job: { ...job, consecutiveFailures: 0 } },
        {
          queries,
          meta: unitMetaOf(unit),
          knownKeys: new Set(turn.briefs.map((brief) => brief.canonicalKey)),
          engines: turn.engines,
          tunables: {
            ...rules.tunables,
            newsResolvePerSlice: this.linksToResolve(job, rules, prices.pageFetch),
          },
          maxMinutes: rules.bounds.maxMinutes,
          moneyLeft: () => left,
          lineKey: key,
        },
      ),
    );
    scope.closed = true;
    if (phase.lost) {
      return { step: DeepJobStep.LOST };
    }
    const saved = await this.jobs.checkpoint(
      checkpointAfterOptionSearch(
        context,
        { key, sent: queries.length, phase },
        totalsOf(scope.tally, prices),
        rules.bounds.maxLinks,
      ),
    );
    this.logger.log(
      `research.deep option job=${job.id} line=${key} asked=${String(phase.attempted.length)} answered=${String(phase.units.answered)}`,
    );
    return saved === null ? { step: DeepJobStep.LOST } : this.next(context, saved, phase);
  }

  /** Opening a news link is the job's own cost: only as many as the job's own share still pays for. */
  private linksToResolve(job: ResearchJob, rules: DeepJobSliceRules, pagePrice: number): number {
    const { bounds, tunables } = rules;
    if (bounds.maxCostMicroUsd === null || pagePrice === 0) {
      return tunables.newsResolvePerSlice;
    }
    const left = Math.max(0, bounds.maxCostMicroUsd - committedMicroUsdOf(job));
    return Math.min(tunables.newsResolvePerSlice, Math.floor(left / pagePrice));
  }

  private next(
    { limits }: DeepJobSliceContext,
    job: ResearchJob,
    phase: DeepJobSearchPhase,
  ): DeepJobStepResult {
    return phase.rateLimited || phase.consecutiveFailures >= limits.failuresBeforeBackoff
      ? {
          step: DeepJobStep.BACKOFF,
          job,
          delayMs: backoffDelayMs(Math.max(1, phase.consecutiveFailures), limits),
        }
      : { step: DeepJobStep.CONTINUE, job };
  }
}
