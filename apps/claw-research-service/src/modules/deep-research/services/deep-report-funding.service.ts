import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  type DeepResearchReportCallAnswer,
  DeepResearchReportCallOutcome,
  DeepResearchReportCallRefusal,
  type DeepResearchReportFundingAnswer,
  type ModelCostRates,
} from '@claw/shared-types';

import { BusinessException } from '../../../common/errors/business.exception';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import {
  ResearchChargeStatus,
  type ResearchJob,
  ResearchJobStatus,
} from '../../../generated/prisma';
import { DeepReportRateClient } from '../clients/deep-report-rate.client';
import { MS_PER_MINUTE } from '../constants/deep-planner.constants';
import { DEEP_PRICE_POLICY_UNKNOWN_CODE } from '../constants/deep-price-policy.constants';
import {
  DEEP_REPORT_FUNDING_MESSAGE_KEY,
  DEEP_REPORT_HOLD_TRIES,
  DEEP_REPORT_OPERATION_PREFIX,
} from '../constants/deep-report-funding.constants';
import type {
  DeepReportCallBooking,
  DeepReportCallOpenDto,
  DeepReportCallResultDto,
  DeepReportFundingDto,
} from '../dto/deep-report-funding.dto';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { ResearchJobChargeRepository } from '../repositories/research-job-charge.repository';
import { ResearchJobReportChargeRepository } from '../repositories/research-job-report-charge.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { deepReportRatesSchema } from '../schemas/deep-report-rates.schema';
import type { DeepReportCharge } from '../types/deep-report-funding.types';
import { hasNewerPricePolicy, implementsPricePolicy } from '../utilities/deep-price-policy.utility';
import { optionCapsOf } from '../utilities/deep-job-money.utility';
import { callCostOf, callSizeOf, highestRatesOf } from '../utilities/deep-report-funding.utility';
import { isPastLastCall } from '../utilities/deep-plan-document.utility';
import { DeepPlannerLimitsService } from './deep-planner-limits.service';

/**
 * Pays for the report of a job with an accepted limit, out of the money kept for it. chat-service writes the report
 * and asks here before every model call: a grant is one row of the job's ledger, so it belongs to one job, is given
 * once per operation and is good for a short time. Asked again while that call is open, the answer is the same grant. chat-service then tells how the call ended, and the cost is worked
 * out here at the prices the grant was given at. A failed booking is an error to the caller, never swallowed: the
 * hold stays and chat-service sends the same words again.
 */
@Injectable()
export class DeepReportFundingService {
  private readonly logger = new Logger(DeepReportFundingService.name);

  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly reportCharges: ResearchJobReportChargeRepository,
    private readonly charges: ResearchJobChargeRepository,
    private readonly rates: DeepReportRateClient,
    private readonly planner: DeepPlannerLimitsService,
  ) {}

  /** What is left for the report and what each model would cost, so the writer can plan how long it can be. */
  async terms(jobId: string, body: DeepReportFundingDto): Promise<DeepResearchReportFundingAnswer> {
    const job = await this.jobOf(jobId, body.userId);
    if (!this.waits(job) || isPastLastCall(job)) {
      return { waiting: false, reserveMicroUsd: 0, models: [] };
    }
    const priced = await Promise.all(
      body.models.map(async ({ provider, model }) => {
        const rates = await this.rates.of(provider, model);
        return rates === null ? [] : [{ provider, model, ...highestRatesOf(rates) }];
      }),
    );
    return { waiting: true, reserveMicroUsd: this.leftOf(job), models: priced.flat() };
  }

  async open(
    jobId: string,
    body: DeepReportCallOpenDto,
    now: Date = new Date(),
  ): Promise<DeepResearchReportCallAnswer> {
    const job = await this.jobOf(jobId, body.userId);
    if (!this.waits(job)) {
      return this.refused(jobId, DeepResearchReportCallRefusal.NOT_WAITING);
    }
    // Like money that ran out: the writer stops there and sends the sections it has.
    if (isPastLastCall(job)) {
      return this.refused(jobId, DeepResearchReportCallRefusal.NO_ROOM);
    }
    const rates = await this.rates.of(body.provider, body.model);
    if (rates === null) {
      return this.refused(jobId, DeepResearchReportCallRefusal.NO_PRICE);
    }
    for (let tries = 0; tries < DEEP_REPORT_HOLD_TRIES; tries += 1) {
      const answer = await this.tryOpen(jobId, body, rates, now);
      if (answer !== null) {
        return answer;
      }
    }
    return this.refused(jobId, DeepResearchReportCallRefusal.NO_ROOM);
  }

  /** Books how a granted call ended. Also after the job ended or the grant ran out: the call was made. */
  async close(jobId: string, body: DeepReportCallResultDto): Promise<DeepReportCallBooking> {
    await this.jobOf(jobId, body.userId);
    const key =
      body.grantId === undefined
        ? { operationId: this.rowNameOf(body.operationId ?? '') }
        : { grantId: body.grantId };
    const charge = await this.reportCharges.find(jobId, key);
    if (charge === null) {
      throw new EntityNotFoundException(
        'ResearchJobCharge',
        body.grantId ?? body.operationId ?? '',
      );
    }
    if (body.outcome === DeepResearchReportCallOutcome.NOT_SENT) {
      return { booked: await this.charges.release(jobId, charge.operationId) };
    }
    const cost =
      body.usage === undefined
        ? null
        : callCostOf(deepReportRatesSchema.parse(charge.modelRates) as ModelCostRates, body.usage);
    return body.outcome === DeepResearchReportCallOutcome.UNUSABLE || cost === null
      ? { booked: await this.charges.unknown(jobId, charge.operationId, cost) }
      : { booked: await this.charges.settle(jobId, charge.operationId, cost) };
  }

  /** Null when another request came between the look and the hold: look again. */
  private async tryOpen(
    jobId: string,
    body: DeepReportCallOpenDto,
    rates: ModelCostRates,
    now: Date,
  ): Promise<DeepResearchReportCallAnswer | null> {
    const operationId = this.rowNameOf(body.operationId);
    // Before the money left is looked at: this call may be what took it.
    const known = await this.reportCharges.find(jobId, { operationId });
    if (known !== null) {
      return this.answerAgain(jobId, body, rates, known);
    }
    const job = await this.jobOf(jobId, body.userId);
    const left =
      body.lineKey === undefined ? this.leftOf(job) : await this.optionLeft(job, body.lineKey);
    const size = callSizeOf(rates, body, left);
    if (size === null) {
      return this.refused(jobId, DeepResearchReportCallRefusal.NO_ROOM);
    }
    const held = await this.reportCharges.hold({
      jobId,
      operationId,
      maxMicroUsd: size.maxMicroUsd,
      modelRates: rates,
      createdAt: now,
      ...(body.lineKey === undefined ? {} : { lineKey: body.lineKey }),
    });
    return held.result === DeepJobHoldResult.HELD
      ? this.granted(jobId, body, held.grantId, size.maxOutputTokens, now)
      : null;
  }

  /**
   * The answer to a request may be lost on its way, so chat-service asks once more under the same name. While that
   * call is open and is for the same model, it gets the grant it was given, good until the same moment.
   */
  private answerAgain(
    jobId: string,
    body: DeepReportCallOpenDto,
    rates: ModelCostRates,
    known: DeepReportCharge,
  ): DeepResearchReportCallAnswer {
    const stored = deepReportRatesSchema.parse(known.modelRates) as ModelCostRates;
    const size =
      known.status === ResearchChargeStatus.HELD &&
      stored.provider === rates.provider &&
      stored.model === rates.model
        ? callSizeOf(stored, body, Number(known.maxMicroUsd))
        : null;
    return size === null
      ? this.refused(jobId, DeepResearchReportCallRefusal.REPEATED)
      : this.granted(jobId, body, known.id, size.maxOutputTokens, known.createdAt);
  }

  private granted(
    jobId: string,
    { operationId, provider, model }: DeepReportCallOpenDto,
    grantId: string,
    maxOutputTokens: number,
    since: Date,
  ): DeepResearchReportCallAnswer {
    const life = this.planner.current().reportCallMinutes * MS_PER_MINUTE;
    const expiresAt = new Date(since.getTime() + life).toISOString();
    return {
      granted: true,
      grant: { grantId, jobId, operationId, provider, model, maxOutputTokens, expiresAt },
    };
  }

  private rowNameOf(operationId: string): string {
    return `${DEEP_REPORT_OPERATION_PREFIX}${operationId}`;
  }

  /** Another person's job is a 404. A rule this image does not run is a 503, so the caller waits for one that does. */
  private async jobOf(jobId: string, userId: string): Promise<ResearchJob> {
    const job = await this.jobs.findOwned(jobId, userId);
    if (job?.deletedAt !== null) {
      throw new EntityNotFoundException('ResearchJob', jobId);
    }
    if (!implementsPricePolicy(job.pricePolicyVersion)) {
      throw new BusinessException(
        DEEP_REPORT_FUNDING_MESSAGE_KEY,
        DEEP_PRICE_POLICY_UNKNOWN_CODE,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    return job;
  }

  private waits(job: ResearchJob): boolean {
    return (
      hasNewerPricePolicy(job.pricePolicyVersion) &&
      job.status === ResearchJobStatus.WRITING &&
      !job.cancelRequested
    );
  }

  private leftOf(job: ResearchJob): number | null {
    return job.maxCostMicroUsd === null ? null : Number(job.finalizationReserveMicroUsd);
  }

  /** What the option may still spend; 0 for an option the job does not have. */
  private async optionLeft(job: ResearchJob, lineKey: string): Promise<number> {
    const cap = optionCapsOf(job.optionCaps).get(lineKey) ?? 0n;
    const used = (await this.charges.optionUsageOf(job.id)).get(lineKey) ?? 0n;
    return Number(cap > used ? cap - used : 0n);
  }

  private refused(
    jobId: string,
    refusal: DeepResearchReportCallRefusal,
  ): DeepResearchReportCallAnswer {
    this.logger.log(`research.deep report call refused job=${jobId} refusal=${refusal}`);
    return { granted: false, refusal };
  }
}
