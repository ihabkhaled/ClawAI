import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { DEEP_PLANNER_ROLE } from '../constants/deep-planner.constants';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { DeepModelCallService } from '../services/deep-model-call.service';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import { documentFromDraft } from '../utilities/deep-plan-document.utility';
import { planPrompt } from '../utilities/deep-plan-prompt.utility';
import {
  catalogQueriesOf,
  catalogSitesOf,
  scheduledCountOf,
} from '../utilities/deep-plan-schedule.utility';
import { codePlanOf, planFromReply } from '../utilities/deep-plan-vetting.utility';
import type { ResearchJob } from '../../../generated/prisma';
import type { DeepJobSliceContext } from '../types/deep-research.types';
import type {
  DeepPlanCatalogSite,
  DeepPlanDraft,
  DeepPlannerLimits,
  DeepPlanQuery,
} from '../types/deep-planner.types';

/**
 * Stage PLANNING. A platform model reads the topic and the focus the user wrote, and nothing else, and answers with
 * sub-questions, queries, languages and countries. Code vets every query before it can reach a search. A missing
 * role, a slow, broken, huge or empty answer, a held-back call or any error gives the plan the code writes itself,
 * which is today's method. The plan is saved once; a job that is resumed keeps it.
 */
@Injectable()
export class DeepJobPlannerManager {
  private readonly logger = new Logger(DeepJobPlannerManager.name);

  constructor(
    private readonly models: DeepModelCallService,
    private readonly evidence: ResearchJobEvidenceRepository,
    private readonly planner: DeepPlannerLimitsService,
  ) {}

  /** The job with its plan saved; the same job when it has one or has already searched; null when the lease is lost. */
  async ensure(context: DeepJobSliceContext): Promise<ResearchJob | null> {
    const { job } = context;
    if (job.researchPlan !== null || job.queriesUsed > 0) {
      return job;
    }
    const limits = this.planner.current();
    await this.evidence.saveStage(job.id, context.leaseToken, 'PLANNING');
    const draft = await this.draftOf(job, limits);
    const sites = await this.sitesOf(draft, limits);
    const catalog = catalogQueriesOf(sites, job.topic, draft.language);
    const held = draft.queries.length - scheduledCountOf(draft.queries.length, limits);
    const queries: DeepPlanQuery[] = [
      ...draft.queries.slice(0, draft.queries.length - held),
      ...catalog,
    ];
    const reserve = draft.queries.slice(draft.queries.length - held);
    const document = documentFromDraft(draft, {
      catalogSites: sites,
      scheduled: queries.length,
      queries,
      reserve,
    });
    return this.evidence.savePlan({
      jobId: job.id,
      leaseToken: context.leaseToken,
      document,
      columns: {
        language: draft.language,
        languages: [...new Set([...job.languages, ...draft.languages])],
        countries: [...new Set([...job.countries, ...draft.countries])],
      },
      stage: 'SEARCHING',
    });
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
  private async draftOf(job: ResearchJob, limits: DeepPlannerLimits): Promise<DeepPlanDraft> {
    // The off switch is read before anything is looked up or paid for.
    if (!limits.plannerEnabled) {
      return codePlanOf(job, limits);
    }
    try {
      const session = await this.models.open(job, DEEP_PLANNER_ROLE, limits.planCallTimeoutMs);
      if (session === null) {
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
