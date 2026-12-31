import { HttpStatus, Injectable, Logger } from '@nestjs/common';

import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import type { PaidRequestTicket } from '../../../common/types/paid-request.types';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import {
  DEEP_BASE_LINE_KEY,
  DEEP_JOB_MONEY_REFUSED_MESSAGE_KEY,
} from '../constants/deep-ledger.constants';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { ResearchJobChargeRepository } from '../repositories/research-job-charge.repository';
import { hasNewerPricePolicy } from '../utilities/deep-price-policy.utility';
import type { DeepJobRequestCharges, DeepLedgerJob } from '../types/deep-ledger.types';

/**
 * Holds money before every paid call of a job and books it after. Only jobs of a price rule newer than the released
 * one use it, and this image starts none of them. A booking that fails is logged and leaves the hold: the job loses
 * room, the owner is never charged for what is not booked, and the call's own result is kept.
 */
@Injectable()
export class DeepJobLedgerService {
  private readonly logger = new Logger(DeepJobLedgerService.name);

  constructor(private readonly charges: ResearchJobChargeRepository) {}

  appliesTo(job: Pick<DeepLedgerJob, 'pricePolicyVersion'>): boolean {
    return hasNewerPricePolicy(job.pricePolicyVersion);
  }

  /** `HELD` = the call may be sent. A row without a price holds nothing and needs no lease. */
  async open(
    job: DeepLedgerJob,
    operationId: string,
    maxMicroUsd: number,
    /** The price line the call belongs to: the job itself, or an option the person added. */
    lineKey: string = DEEP_BASE_LINE_KEY,
  ): Promise<DeepJobHoldResult> {
    if (job.leaseToken === null) {
      return DeepJobHoldResult.NO_ROOM;
    }
    return this.charges.hold({
      jobId: job.id,
      leaseToken: job.leaseToken,
      operationId,
      lineKey,
      maxMicroUsd,
    });
  }

  async settle(job: DeepLedgerJob, operationId: string, costMicroUsd: number): Promise<void> {
    // The amount is in the name, so a failed booking can be found and carried by hand.
    await this.book(job, `${operationId} costMicroUsd=${String(costMicroUsd)}`, () =>
      this.charges.settle(job.id, operationId, costMicroUsd),
    );
  }

  async release(job: DeepLedgerJob, operationId: string): Promise<void> {
    await this.book(job, operationId, () => this.charges.release(job.id, operationId));
  }

  async unknown(
    job: DeepLedgerJob,
    operationId: string,
    costMicroUsd: number | null,
  ): Promise<void> {
    await this.book(job, operationId, () =>
      this.charges.unknown(job.id, operationId, costMicroUsd),
    );
  }

  /** Before an ended job is settled: what is still held was never booked and is not the owner's to pay. */
  async closeOpen(jobId: string): Promise<void> {
    const open = await this.charges.closeOpen(jobId);
    if (open > 0) {
      this.logger.error(
        `research.deep ledger ALERT unbooked calls job=${jobId} count=${String(open)}`,
      );
    }
  }

  /** One hold for every request of one call, each at `priceMicroUsd`. */
  requests(
    job: DeepLedgerJob,
    operationPrefix: string,
    priceMicroUsd: number,
    lineKey: string = DEEP_BASE_LINE_KEY,
  ): DeepJobRequestCharges {
    const sent: string[] = [];
    const unpaid = new Set<string>();
    let asked = 0;
    const open = async (): Promise<PaidRequestTicket> => {
      asked += 1;
      const operationId = `${operationPrefix}:${String(asked)}`;
      const result = await this.open(job, operationId, priceMicroUsd, lineKey);
      if (result !== DeepJobHoldResult.HELD) {
        throw this.refusal(result);
      }
      return {
        sent: () => {
          sent.push(operationId);
        },
        notSent: () => this.release(job, operationId),
      };
    };
    return {
      gate: {
        open,
        // Every request of a page has the same price, so any one still paid may stand for the one named.
        unpaid: () => {
          const stillPaid = sent.find((operationId) => !unpaid.has(operationId));
          if (stillPaid !== undefined) {
            unpaid.add(stillPaid);
          }
        },
      },
      answered: async () => {
        for (const operationId of sent) {
          await (unpaid.has(operationId)
            ? this.unknown(job, operationId, priceMicroUsd)
            : this.settle(job, operationId, priceMicroUsd));
        }
      },
      failed: async (rejectedLast) => {
        const rejected = rejectedLast ? sent.at(-1) : undefined;
        for (const operationId of sent) {
          await (operationId === rejected
            ? this.release(job, operationId)
            : this.unknown(job, operationId, priceMicroUsd));
        }
      },
    };
  }

  private refusal(result: DeepJobHoldResult): BusinessException {
    return new BusinessException(
      DEEP_JOB_MONEY_REFUSED_MESSAGE_KEY,
      ResearchErrorCode.JOB_MONEY_REFUSED,
      HttpStatus.CONFLICT,
      { reason: result },
    );
  }

  private async book(
    job: Pick<DeepLedgerJob, 'id'>,
    what: string,
    write: () => Promise<boolean>,
  ): Promise<void> {
    try {
      await write();
    } catch (error) {
      this.logger.error(
        `research.deep ledger booking failed job=${job.id} operation=${what}: ${describeErrorForLog(error)}`,
      );
    }
  }
}
