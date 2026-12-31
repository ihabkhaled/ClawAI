import { Injectable, Logger, Optional } from '@nestjs/common';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { type ResearchJob, ResearchSourceType } from '../../../generated/prisma';
import { ResearchSpendKind } from '../../governance/enums/research-spend-kind.enum';
import { ResearchSpendService } from '../../governance/services/research-spend.service';
import { DEEP_JOB_ACADEMIC_WEIGHT } from '../constants/deep-research.constants';
import {
  DEEP_SOCIAL_OPERATION_ID,
  deepSocialFollowUpOperationId,
} from '../constants/deep-ledger.constants';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { DeepJobLedgerService } from '../services/deep-job-ledger.service';
import { DeepJobSocialSearchPort } from '../ports/deep-job-social-search.port';
import { hitsOfQuery } from '../utilities/deep-job-sources.utility';
import type { PlatformTaggedResult } from '../../platforms/types/platform.types';
import type { DeepJobSocialOutcome } from '../types/deep-discovery.types';
import type { DeepJobAcademicFound, DeepSocialFollowUp } from '../types/deep-research.types';

/**
 * One social round: the topic (once per job), or a gap round's question (`research.deepGaps.socialRounds`), to the
 * enabled social vendor rows through the port, whose results join the job's links like any other. Always passes the job id and the money left under the job's cap, so vendor spend counts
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
    @Optional() private readonly ledger?: DeepJobLedgerService,
  ) {}

  /** `budgetMicroUsd`: money left under the cap now; zero or less skips the round, null means no cap. */
  async run(
    job: ResearchJob,
    budgetMicroUsd: number | null,
    followUp: DeepSocialFollowUp | null = null,
  ): Promise<DeepJobAcademicFound> {
    const none: DeepJobAcademicFound = { hits: [], providersUsed: [] };
    if (this.social === undefined || (budgetMicroUsd !== null && budgetMicroUsd <= 0)) {
      return none;
    }
    const operationId =
      followUp === null ? DEEP_SOCIAL_OPERATION_ID : deepSocialFollowUpOperationId(followUp.round);
    const query = followUp?.query ?? job.topic;
    const ledger = this.ledger?.appliesTo(job) === true ? this.ledger : undefined;
    // The money left is the most the round may pay, so all of it is held while it runs.
    if (
      ledger !== undefined &&
      (await ledger.open(job, operationId, budgetMicroUsd ?? 0)) !== DeepJobHoldResult.HELD
    ) {
      return none;
    }
    try {
      const outcome = await this.social.search({
        jobId: job.id,
        query,
        languages: job.languages,
        budgetMicroUsd,
      });
      const vendorCostMicroUsd = await this.book(job, ledger, operationId, outcome);
      return { ...this.found(query, outcome.results), vendorCostMicroUsd };
    } catch (error) {
      await ledger?.unknown(job, operationId, null);
      this.logger.warn(`research.deep social search failed: ${describeErrorForLog(error)}`);
      return none;
    }
  }

  /**
   * Books what the round cost and answers what of it is on the job. With a ledger only what was measured is: an
   * estimate of failed calls is not the owner's to pay.
   */
  private async book(
    job: ResearchJob,
    ledger: DeepJobLedgerService | undefined,
    operationId: string,
    outcome: DeepJobSocialOutcome,
  ): Promise<number> {
    const estimated = outcome.estimatedMicroUsd ?? 0;
    const measured = Math.max(0, outcome.costMicroUsd);
    const spent = measured + Math.max(0, estimated);
    const record = (): void => {
      this.spend?.recordCost(job.userId, ResearchSpendKind.PLATFORM, spent, 'VENDOR');
    };
    if (ledger === undefined || this.spend === undefined) {
      record();
    } else {
      this.spend.runOnLedger(record);
    }
    if (estimated > 0) {
      this.logger.log(
        `research.deep vendor cost booked job=${job.id} measured=${String(outcome.costMicroUsd)} ` +
          `atEstimate=${String(estimated)} (failed or timed-out calls the vendor may still bill)`,
      );
    }
    if (ledger === undefined) {
      return spent;
    }
    await (estimated > 0 && measured === 0
      ? ledger.unknown(job, operationId, estimated)
      : ledger.settle(job, operationId, measured));
    return measured;
  }

  private found(
    query: string,
    results: ReadonlyArray<{
      url: string;
      title: string;
      snippet?: string | null;
      publishedAt?: string | null;
      platform: string;
    }>,
  ): DeepJobAcademicFound {
    const tagged: PlatformTaggedResult[] = results.map((result) => ({
      id: result.url,
      url: result.url,
      title: result.title,
      snippet: result.snippet ?? null,
      score: 1,
      freshness: null,
      publishedAt: result.publishedAt ?? null,
      providerKind: `SOCIAL:${result.platform}`,
      platform: result.platform,
    }));
    return {
      hits: hitsOfQuery(query, tagged, DEEP_JOB_ACADEMIC_WEIGHT).map((hit, position) => ({
        ...hit,
        rankPage: 1,
        rankPosition: position + 1,
        sourceType: ResearchSourceType.SOCIAL,
      })),
      providersUsed: [...new Set(results.map((result) => `SOCIAL:${result.platform}`))],
    };
  }
}
