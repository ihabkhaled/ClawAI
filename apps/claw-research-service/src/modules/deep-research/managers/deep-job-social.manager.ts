import { Injectable, Logger, Optional } from '@nestjs/common';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { type ResearchJob, ResearchSourceType } from '../../../generated/prisma';
import { ResearchSpendKind } from '../../governance/enums/research-spend-kind.enum';
import { ResearchSpendService } from '../../governance/services/research-spend.service';
import { DEEP_JOB_ACADEMIC_WEIGHT } from '../constants/deep-research.constants';
import { DeepJobSocialSearchPort } from '../ports/deep-job-social-search.port';
import { hitsOfQuery } from '../utilities/deep-job-sources.utility';
import type { PlatformTaggedResult } from '../../platforms/types/platform.types';
import type { DeepJobAcademicFound } from '../types/deep-research.types';

/**
 * A job's one social round: the topic to the enabled social vendor rows through the port, whose results join the
 * job's links like any other. Always passes the job id and the money left under the job's cap, so vendor spend counts
 * INSIDE that cap. What the vendors charged, measured or (for a call that failed but may still be billed) estimated,
 * is booked once on the job through the run's spend scope, so it reaches the job's cost, the run ledger and the
 * platform monthly budget. A port that is not bound, or fails, gives nothing and never stops the job.
 */
@Injectable()
export class DeepJobSocialManager {
  private readonly logger = new Logger(DeepJobSocialManager.name);

  constructor(
    @Optional() private readonly social?: DeepJobSocialSearchPort,
    @Optional() private readonly spend?: ResearchSpendService,
  ) {}

  /** `budgetMicroUsd`: money left under the cap now; zero or less skips the round, null means no cap. */
  async run(job: ResearchJob, budgetMicroUsd: number | null): Promise<DeepJobAcademicFound> {
    const none: DeepJobAcademicFound = { hits: [], providersUsed: [] };
    if (this.social === undefined || (budgetMicroUsd !== null && budgetMicroUsd <= 0)) {
      return none;
    }
    try {
      const outcome = await this.social.search({
        jobId: job.id,
        query: job.topic,
        languages: job.languages,
        budgetMicroUsd,
      });
      const estimated = outcome.estimatedMicroUsd ?? 0;
      const vendorCostMicroUsd = Math.max(0, outcome.costMicroUsd) + Math.max(0, estimated);
      this.spend?.recordCost(job.userId, ResearchSpendKind.PLATFORM, vendorCostMicroUsd, 'VENDOR');
      if (estimated > 0) {
        this.logger.log(
          `research.deep vendor cost booked job=${job.id} measured=${String(outcome.costMicroUsd)} ` +
            `atEstimate=${String(estimated)} (failed or timed-out calls the vendor may still bill)`,
        );
      }
      return { ...this.found(job, outcome.results), vendorCostMicroUsd };
    } catch (error) {
      this.logger.warn(`research.deep social search failed: ${describeErrorForLog(error)}`);
      return none;
    }
  }

  private found(
    job: ResearchJob,
    results: ReadonlyArray<{
      url: string;
      title: string;
      snippet?: string | null;
      pageText?: string;
      publishedAt?: string | null;
      platform: string;
    }>,
  ): DeepJobAcademicFound {
    const tagged: PlatformTaggedResult[] = results.map((result) => ({
      id: result.url,
      url: result.url,
      title: result.title,
      snippet: result.snippet ?? null,
      ...(result.pageText === undefined ? {} : { pageText: result.pageText }),
      score: 1,
      freshness: null,
      publishedAt: result.publishedAt ?? null,
      providerKind: `SOCIAL:${result.platform}`,
      platform: result.platform,
    }));
    return {
      hits: hitsOfQuery(job.topic, tagged, DEEP_JOB_ACADEMIC_WEIGHT).map((hit, position) => ({
        ...hit,
        rankPage: 1,
        rankPosition: position + 1,
        sourceType: ResearchSourceType.SOCIAL,
      })),
      providersUsed: [...new Set(results.map((result) => `SOCIAL:${result.platform}`))],
    };
  }
}
