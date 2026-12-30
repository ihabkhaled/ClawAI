import { Injectable, Logger } from '@nestjs/common';
import type { DeepResearchLineFacts, DeepResearchMoneyView } from '@claw/shared-types';

import type { ResearchJob } from '../../../generated/prisma';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { DeepAllowanceClient } from '../clients/deep-allowance.client';
import { ResearchJobChargeRepository } from '../repositories/research-job-charge.repository';
import { lineFactsOf } from '../utilities/deep-job-money.utility';
import { owesNothing } from '../utilities/deep-job-settlement.utility';
import { hasNewerPricePolicy, implementsPricePolicy } from '../utilities/deep-price-policy.utility';

/**
 * The money side of one job under the rule with an accepted limit: what each part of it did, and the amounts its owner
 * sees. This service knows costs, auth-service knows prices, so every amount shown comes from auth-service.
 */
@Injectable()
export class DeepJobMoneyService {
  private readonly logger = new Logger(DeepJobMoneyService.name);

  constructor(
    private readonly charges: ResearchJobChargeRepository,
    private readonly allowance: DeepAllowanceClient,
  ) {}

  async linesOf(job: ResearchJob): Promise<DeepResearchLineFacts[]> {
    return lineFactsOf(job, await this.charges.optionTotals(job.id, job.finishedAt));
  }

  /** Undefined for a job without such a limit; null when its money cannot be read now. Never fails the job's page. */
  async viewOf(job: ResearchJob): Promise<DeepResearchMoneyView | null | undefined> {
    const { pricePolicyVersion, requestKey } = job;
    if (
      !hasNewerPricePolicy(pricePolicyVersion) ||
      !implementsPricePolicy(pricePolicyVersion) ||
      owesNothing(job) ||
      requestKey === null
    ) {
      return undefined;
    }
    try {
      return await this.allowance.money({
        userId: job.userId,
        requestId: requestKey,
        pricePolicyVersion,
        // An ended job writes no report any more, so nothing is kept for one.
        heldCostMicroUsd: Number(
          job.heldMicroUsd + (job.finishedAt === null ? job.finalizationReserveMicroUsd : 0n),
        ),
        lines: await this.linesOf(job),
      });
    } catch (error) {
      this.logger.warn(`research.deep money unread job=${job.id}: ${describeErrorForLog(error)}`);
      return null;
    }
  }
}
