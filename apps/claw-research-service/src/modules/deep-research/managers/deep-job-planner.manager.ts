import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { DEEP_PLANNER_ROLE } from '../constants/deep-planner.constants';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepModelCallService } from '../services/deep-model-call.service';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import { documentFromDraft } from '../utilities/deep-plan-document.utility';
import { languagesPrompt, planPrompt } from '../utilities/deep-plan-prompt.utility';
import { DEEP_SCOPE_LANGUAGE_BATCH } from '../constants/deep-research-scope.constants';
import { emptyPlanState, planStateOf } from '../utilities/deep-job-plan-state.utility';
import { queryKeyOf } from '../utilities/deep-job-query-planner.utility';
import { languageQueriesOf, primaryOf } from '../utilities/deep-option-work.utility';
import { wantedLanguagesOf } from '../utilities/deep-research-scope.utility';
import { renewSliceLease } from '../utilities/deep-slice-lease.utility';
import type { DeepResearchScope } from '../types/deep-research-scope.types';
import {
  catalogQueriesOf,
  catalogSitesOf,
  scheduledCountOf,
} from '../utilities/deep-plan-schedule.utility';
import { codePlanOf, focusQueriesOf, planFromReply } from '../utilities/deep-plan-vetting.utility';
import type { ResearchJob } from '../../../generated/prisma';
import type { DeepJobSliceContext } from '../types/deep-research.types';
import type {
  DeepModelSession,
  DeepPlanCatalogSite,
  DeepPlanDraft,
  DeepPlannerLimits,
  DeepPlanQuery,
} from '../types/deep-planner.types';

/**
 * Stage PLANNING. A platform model reads the topic and the focus the user wrote, and nothing else, and answers with
 * sub-questions, queries, languages and countries. Code vets every query before it can reach a search. A missing
 * role, a slow, broken, huge or empty answer, a held-back call or any error gives the plan the code writes itself,
 * which is today's method. The plan is saved once; a job that is resumed keeps it, one its owner redirected gets a new one. Planning every language takes
 * several calls, longer than one lease: the lease is renewed before each, and a job that was lost, cancelled or told
 * to finish pays for no further call.
 */
@Injectable()
export class DeepJobPlannerManager {
  private readonly logger = new Logger(DeepJobPlannerManager.name);

  constructor(
    private readonly models: DeepModelCallService,
    private readonly evidence: ResearchJobEvidenceRepository,
    private readonly planner: DeepPlannerLimitsService,
    private readonly jobs: ResearchJobRepository,
  ) {}

  /** The job with its plan saved; the same job when it has one or has already searched; null when the lease is lost. */
  async ensure(context: DeepJobSliceContext): Promise<ResearchJob | null> {
    const { job } = context;
    const { scope, replan } = planStateOf(job.planState);
    if (job.researchPlan !== null || (job.queriesUsed > 0 && replan === undefined)) {
      return job;
    }
    const limits = this.planner.current();
    await this.evidence.saveStage(job.id, context.leaseToken, 'PLANNING');
    const drafted = await this.draftOf(context, limits);
    // Without a model's plan the new focus still has to be searched for.
    const planned =
      replan === undefined || drafted.queries.length > 0
        ? drafted
        : { ...drafted, queries: focusQueriesOf(job, limits) };
    const draft = await this.scopedDraft(context, planned, scope, limits);
    const sites = await this.sitesOf(draft, limits);
    const catalog = catalogQueriesOf(sites, job.topic, draft.language);
    // The first search of a language the person asked for is never held back for a later round.
    const own = draft.queries.filter((query) => !draft.added.has(query));
    const held = own.length - scheduledCountOf(own.length, limits);
    const queries: DeepPlanQuery[] = [
      ...own.slice(0, own.length - held),
      ...draft.added,
      ...catalog,
    ];
    const reserve = own.slice(own.length - held);
    const { added: _added, ...plain } = draft;
    const document = {
      ...documentFromDraft(plain, {
        catalogSites: sites,
        scheduled: queries.length,
        queries,
        reserve,
      }),
      // A redirected job does not get its follow-up rounds a second time.
      ...(replan === undefined ? {} : { gapRounds: replan.gapRounds }),
    };
    return this.evidence.savePlan({
      jobId: job.id,
      leaseToken: context.leaseToken,
      document,
      columns: {
        language: draft.language,
        languages:
          scope?.languageScope === undefined
            ? [...new Set([...job.languages, ...draft.languages])]
            : draft.languages,
        countries: [...new Set([...job.countries, ...draft.countries])],
      },
      stage: 'SEARCHING',
    });
  }

  /**
   * The plan held to the person's language choice: queries in other languages are dropped, and each asked language
   * the planner wrote nothing for gets a native first search from the planner model. A language that still has none
   * stays in the plan, so the report says it was not searched.
   */
  private async scopedDraft(
    context: DeepJobSliceContext,
    draft: DeepPlanDraft,
    scope: DeepResearchScope | undefined,
    limits: DeepPlannerLimits,
  ): Promise<DeepPlanDraft & { added: ReadonlySet<DeepPlanQuery> }> {
    const wanted = wantedLanguagesOf(scope, draft.language);
    if (wanted === null) {
      return { ...draft, added: new Set() };
    }
    // `zh` and `zh-Hans` are one language: a query takes the asked tag, so its searches count for it.
    const asked = new Map(wanted.map((tag) => [primaryOf(tag), tag]));
    const own = draft.queries.flatMap((query) => {
      if (query.language === null) {
        return [query];
      }
      const language = asked.get(primaryOf(query.language));
      return language === undefined ? [] : [{ ...query, language }];
    });
    const covered = new Set(own.flatMap((query) => query.language ?? []));
    const added = await this.firstSearches(
      context,
      wanted.filter((language) => !covered.has(language)),
      [...covered],
      own,
      limits,
    );
    return {
      ...draft,
      languages: wanted,
      queries: [...own, ...added],
      added: new Set(added),
    };
  }

  private async firstSearches(
    context: DeepJobSliceContext,
    missing: readonly string[],
    covered: readonly string[],
    own: readonly DeepPlanQuery[],
    limits: DeepPlannerLimits,
  ): Promise<DeepPlanQuery[]> {
    const { job } = context;
    const added: DeepPlanQuery[] = [];
    if (!limits.plannerEnabled || missing.length === 0) {
      return added;
    }
    try {
      const session = await this.openWhileHeld(context, limits);
      for (let at = 0; session !== null && at < missing.length; at += DEEP_SCOPE_LANGUAGE_BATCH) {
        if (!(await renewSliceLease(this.jobs, context, limits.planCallTimeoutMs))) {
          break;
        }
        const wanted = missing.slice(at, at + DEEP_SCOPE_LANGUAGE_BATCH);
        const ask = { covered, wanted, languages: wanted.length, queriesPerLanguage: 1 };
        const reply = await this.models.call(
          job,
          session,
          {
            ...languagesPrompt(job, ask, randomUUID()),
            maxOutputTokens: limits.planMaxOutputTokens,
            timeoutMs: limits.planCallTimeoutMs,
          },
          limits,
        );
        const tagOf = new Map(wanted.map((tag) => [primaryOf(tag), tag]));
        const used = [...own, ...added].map((query) => queryKeyOf(query.query));
        const state = { ...emptyPlanState(), used };
        added.push(
          ...languageQueriesOf(reply?.content ?? '', ask, state, limits)
            .flat()
            .flatMap((query) => {
              const language = tagOf.get(primaryOf(query.language ?? ''));
              return language === undefined ? [] : [{ ...query, language }];
            })
            .map((query) => ({
              ...query,
              country: null,
              sourceType: null,
              subQuestion: null,
              origin: 'MODEL' as const,
            })),
        );
      }
    } catch (error) {
      this.logger.warn(
        `research.deep languages failed job=${job.id}: ${describeErrorForLog(error)}`,
      );
    }
    return added;
  }

  /** The planner's model, looked up under a renewed lease; null = make no call. */
  private async openWhileHeld(
    context: DeepJobSliceContext,
    limits: DeepPlannerLimits,
  ): Promise<DeepModelSession | null> {
    return (await renewSliceLease(this.jobs, context))
      ? this.models.open(context.job, DEEP_PLANNER_ROLE, limits.planCallTimeoutMs)
      : null;
  }

  /** Catalogue outlets of the involved countries, independent ones first. A catalogue that cannot be read adds none. */
  private async sitesOf(
    draft: DeepPlanDraft,
    limits: DeepPlannerLimits,
  ): Promise<DeepPlanCatalogSite[]> {
    if (draft.countries.length === 0 || limits.catalogQueriesPerCountry === 0) {
      return [];
    }
    try {
      return catalogSitesOf(
        await this.evidence.catalogRows(draft.countries),
        draft.countries,
        limits,
      );
    } catch (error) {
      this.logger.warn(`research.deep catalogue not read: ${describeErrorForLog(error)}`);
      return [];
    }
  }

  /** The model's vetted plan, or the code's own. Never throws. */
  private async draftOf(
    context: DeepJobSliceContext,
    limits: DeepPlannerLimits,
  ): Promise<DeepPlanDraft> {
    const { job } = context;
    // The off switch is read before anything is looked up or paid for.
    if (!limits.plannerEnabled) {
      return codePlanOf(job, limits);
    }
    try {
      const session = await this.openWhileHeld(context, limits);
      if (
        session === null ||
        !(await renewSliceLease(this.jobs, context, limits.planCallTimeoutMs))
      ) {
        return codePlanOf(job, limits);
      }
      const prompt = planPrompt(job, randomUUID());
      const reply = await this.models.call(
        job,
        session,
        {
          ...prompt,
          maxOutputTokens: limits.planMaxOutputTokens,
          timeoutMs: limits.planCallTimeoutMs,
        },
        limits,
      );
      const draft = reply?.content ? planFromReply(reply.content, job, limits) : null;
      if (draft === null) {
        this.logger.log(`research.deep plan fell back to code queries job=${job.id}`);
      }
      return draft ?? codePlanOf(job, limits);
    } catch (error) {
      this.logger.warn(`research.deep planner failed job=${job.id}: ${describeErrorForLog(error)}`);
      return codePlanOf(job, limits);
    }
  }
}
