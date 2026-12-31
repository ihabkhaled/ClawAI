import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import {
  DEEP_PLANNER_ROLE,
  DEEP_GAP_JUDGE_CHARS as JUDGE_CHARS,
} from '../constants/deep-planner.constants';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { DeepModelCallService } from '../services/deep-model-call.service';
import {
  codeGapQueries,
  freshQueries,
  isPlateau,
  roundRecordOf,
  weakSubQuestions,
} from '../utilities/deep-gaps.utility';
import { planStateOf } from '../utilities/deep-job-plan-state.utility';
import { gapPrompt } from '../utilities/deep-plan-prompt.utility';
import { queryKeyOf } from '../utilities/deep-job-query-planner.utility';
import { gapQueriesFromReply } from '../utilities/deep-plan-vetting.utility';
import type { ResearchJob } from '../../../generated/prisma';

import type {
  DeepPlannerLimits,
  DeepPlanQuery,
  DeepResearchPlanDocument,
} from '../types/deep-planner.types';

/**
 * Stage GAPS. Finds the sub-questions with weak evidence (in code, from the notes) and adds a bounded number of
 * vetted queries, at most `gapMaxRounds` rounds. The queries come from the plan's held-back ones, from the weak
 * sub-question itself, and, when the planner role is set, from the planner model, which sees only the weak
 * sub-questions (never a note or a page). Skipped when the job has no money, queries or sub-questions left.
 */
@Injectable()
export class DeepJobGapsManager {
  private readonly logger = new Logger(DeepJobGapsManager.name);

  constructor(
    private readonly models: DeepModelCallService,
    private readonly evidence: ResearchJobEvidenceRepository,
  ) {}

  /**
   * The job with the round's queries scheduled, or null when no round was run (the caller then ends the job). A round
   * that finds nothing to add is counted, so the job ends instead of asking again. `keepLease` renews the lease and
   * answers false when the job is cancelled or lost: no model is paid then. Never throws.
   */
  async round(
    job: ResearchJob,
    leaseToken: string,
    plan: DeepResearchPlanDocument,
    limits: DeepPlannerLimits,
    keepLease: () => Promise<boolean>,
  ): Promise<ResearchJob | null> {
    if (
      limits.gapMaxRounds <= plan.gapRounds ||
      plan.subQuestions.length === 0 ||
      job.queriesUsed >= job.maxQueries
    ) {
      return null;
    }
    try {
      return await this.search(job, leaseToken, plan, limits, keepLease);
    } catch (error) {
      this.logger.warn(`research.deep gaps failed job=${job.id}: ${describeErrorForLog(error)}`);
      return null;
    }
  }

  private async search(
    job: ResearchJob,
    leaseToken: string,
    plan: DeepResearchPlanDocument,
    limits: DeepPlannerLimits,
    keepLease: () => Promise<boolean>,
  ): Promise<ResearchJob | null> {
    const pages = await this.evidence.evidenceTexts(job.id, JUDGE_CHARS);
    const weak = weakSubQuestions(
      plan.subQuestions,
      pages.map((page) => page.text),
      limits.gapMinNotes,
    );
    const record = roundRecordOf(pages, weak.length);
    if (isPlateau(plan.rounds?.at(-1), record, limits.minNewSitesPerRound)) {
      this.logger.log(`research.deep gaps job=${job.id} stopped: the last round added nothing`);
      return null;
    }
    const state = planStateOf(job.planState);
    const room = Math.min(limits.gapQueriesPerRound, job.maxQueries - job.queriesUsed);
    const added =
      weak.length === 0
        ? []
        : freshQueries(
            [
              ...(await this.modelQueries(job, plan, weak, limits, keepLease)),
              ...codeGapQueries(plan, state, weak, limits),
            ],
            state,
            room,
          );
    // The queries join the plan's list: search seeds them at the front of the queue (dr-discovery's seam).
    const askedKeys = new Set(added.map((entry) => queryKeyOf(entry.query)));
    const document: DeepResearchPlanDocument = {
      ...plan,
      gapRounds: plan.gapRounds + 1,
      rounds: [...(plan.rounds ?? []), record],
      queries: [...plan.queries, ...added],
      reserve: plan.reserve.filter((entry) => !askedKeys.has(queryKeyOf(entry.query))),
      scheduled: plan.queries.length + added.length,
    };
    const socialQuery =
      document.gapRounds <= limits.gapSocialRounds ? added.at(0)?.query : undefined;
    const saved = await this.evidence.savePlan({
      jobId: job.id,
      leaseToken,
      document,
      stage: 'GAPS',
      // New queries mean the job is searching again: the "nothing new" counter starts over.
      planState: {
        ...state,
        ...(added.length === 0 ? {} : { dryQueries: 0, drySiteQueries: 0 }),
        ...(socialQuery === undefined
          ? {}
          : { socialFollowUp: { query: socialQuery, round: document.gapRounds } }),
      },
    });
    this.logger.log(
      `research.deep gaps job=${job.id} weak=${String(weak.length)} added=${String(added.length)}`,
    );
    return added.length === 0 ? null : saved;
  }

  private async modelQueries(
    job: ResearchJob,
    plan: DeepResearchPlanDocument,
    weak: readonly number[],
    limits: DeepPlannerLimits,
    keepLease: () => Promise<boolean>,
  ): Promise<DeepPlanQuery[]> {
    if (!limits.plannerEnabled) {
      return [];
    }
    const session = await this.models.open(job, DEEP_PLANNER_ROLE, limits.planCallTimeoutMs);
    if (session === null || !(await keepLease())) {
      return [];
    }
    const prompt = gapPrompt(
      weak.flatMap((index) => plan.subQuestions.at(index) ?? []),
      randomUUID(),
    );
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
    return !reply?.content ? [] : gapQueriesFromReply(reply.content, weak, limits, plan.languages);
  }
}
