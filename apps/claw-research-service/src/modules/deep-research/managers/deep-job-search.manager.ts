import { Injectable, Logger } from '@nestjs/common';

import { NO_GOOGLE_ROUTE } from '../../../common/constants/research-engine.constants';
import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { describeFetchFailure } from '../../../common/utilities/describe-fetch-failure.utility';
import { isAllowanceRefusal } from '../../../common/utilities/research-allowance.utility';
import { SearchExecutionService } from '../../search/services/search-execution.service';
import {
  DEEP_JOB_FAILURES_BEFORE_BACKOFF,
  DEEP_JOB_PRIMARY_WEIGHT,
  DEEP_JOB_RATE_LIMIT_PENALTY_MS,
  DEEP_JOB_RESULTS_PER_QUERY,
} from '../constants/deep-research.constants';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepResearchPacerService } from '../services/deep-research-pacer.service';
import { leaseUntilFor, sliceTimeIsUp } from '../utilities/deep-job-limits.utility';
import { planStateOf } from '../utilities/deep-job-plan-state.utility';
import { hitsOfQuery } from '../utilities/deep-job-sources.utility';
import {
  emptySearchPhase,
  isRateLimitedFailure,
  noteAnswer,
} from '../utilities/deep-job-search-phase.utility';
import type { DeepJobSearchPhase, DeepJobSliceContext } from '../types/deep-research.types';

/**
 * The searches of one slice, one at a time and paced. They go ONLY to the
 * expansion providers (free or self-hosted by the cost rule) and never to
 * Google through SerpAPI. Each call holds the owner's `WEB_SEARCH` unit like any
 * research search.
 */
@Injectable()
export class DeepJobSearchManager {
  private readonly logger = new Logger(DeepJobSearchManager.name);

  constructor(
    private readonly search: SearchExecutionService,
    private readonly jobs: ResearchJobRepository,
    private readonly pacer: DeepResearchPacerService,
  ) {}

  async run(
    context: DeepJobSliceContext,
    queries: readonly string[],
    knownKeys: Set<string>,
  ): Promise<DeepJobSearchPhase> {
    const state = planStateOf(context.job.planState);
    const phase = emptySearchPhase(context.job.consecutiveFailures, state);
    for (const [index, query] of queries.entries()) {
      if (!(await this.mayContinue(context, phase))) {
        phase.untried = queries.slice(index);
        break;
      }
      await this.searchOne(context, query, knownKeys, phase);
    }
    return phase;
  }

  /** Stops on a spent bound, a failing provider, the job's own clock, a lost lease or a cancel. */
  private async mayContinue(
    context: DeepJobSliceContext,
    phase: DeepJobSearchPhase,
  ): Promise<boolean> {
    const failing =
      phase.rateLimited || phase.consecutiveFailures >= DEEP_JOB_FAILURES_BEFORE_BACKOFF;
    const retrying = failing && phase.attempted.length > 0;
    if (phase.stop !== null || retrying) {
      return false;
    }
    if (sliceTimeIsUp(context.job, context.startedAt, Date.now())) {
      return false;
    }
    await this.pacer.wait(context.settings.searchIntervalMs);
    const held = await this.jobs.heartbeat(
      context.job.id,
      context.leaseToken,
      leaseUntilFor(context.settings.searchIntervalMs),
    );
    phase.lost = held === null;
    return held !== null && !held.cancelRequested;
  }

  private async searchOne(
    context: DeepJobSliceContext,
    query: string,
    knownKeys: Set<string>,
    phase: DeepJobSearchPhase,
  ): Promise<void> {
    phase.attempted.push(query);
    try {
      const result = await this.search.executeExpansion(
        context.job.userId,
        { query, maxResults: DEEP_JOB_RESULTS_PER_QUERY },
        true,
        NO_GOOGLE_ROUTE,
      );
      if (result === null) {
        phase.stop = DeepJobStopReason.NO_SEARCH_PROVIDER;
        return;
      }
      const weight = query === context.job.topic ? DEEP_JOB_PRIMARY_WEIGHT : 1;
      noteAnswer(phase, result, hitsOfQuery(query, result.results, weight), knownKeys);
      this.slowDownIfLimited(phase);
    } catch (error) {
      this.noteFailure(context.job.id, error, phase);
    }
  }

  private noteFailure(jobId: string, error: unknown, phase: DeepJobSearchPhase): void {
    if (isAllowanceRefusal(error)) {
      phase.stop = DeepJobStopReason.ALLOWANCE_USED;
      return;
    }
    if (
      error instanceof BusinessException &&
      error.code === ResearchErrorCode.NO_ENABLED_PROVIDER
    ) {
      phase.stop = DeepJobStopReason.NO_SEARCH_PROVIDER;
      return;
    }
    phase.failed += 1;
    phase.consecutiveFailures += 1;
    phase.rateLimited = phase.rateLimited || isRateLimitedFailure(error);
    this.slowDownIfLimited(phase);
    this.logger.warn(`research.deep search failed job=${jobId}: ${describeFetchFailure(error)}`);
  }

  private slowDownIfLimited(phase: DeepJobSearchPhase): void {
    if (phase.rateLimited) {
      this.pacer.penalize(DEEP_JOB_RATE_LIMIT_PENALTY_MS);
    }
  }
}
