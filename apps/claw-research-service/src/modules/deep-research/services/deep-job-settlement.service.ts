import { Injectable, Logger, Optional } from '@nestjs/common';

import { DeepJobLedgerService } from './deep-job-ledger.service';
import { DeepJobMoneyService } from './deep-job-money.service';
import { DeepResearchSettleCause, DeepResearchSettlement } from '@claw/shared-types';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { DeepAllowanceClient } from '../clients/deep-allowance.client';
import { DeepAllowanceUnavailableError } from '../errors/deep-allowance-unavailable.error';
import { DeepAllowanceUnknownRequestError } from '../errors/deep-allowance-unknown-request.error';
import { DeepSettleTell } from '../enums/deep-settle-tell.enum';
import { DeepJobAuditEvent } from '../enums/deep-job-audit-event.enum';
import { MS_PER_MINUTE } from '../constants/deep-planner.constants';
import { ResearchJobReportChargeRepository } from '../repositories/research-job-report-charge.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DEFAULT_DEEP_PLANNER_LIMITS } from '../utilities/deep-planner-limits.utility';
import { owesNothing, settleDecisionOf } from '../utilities/deep-job-settlement.utility';
import { hasNewerPricePolicy, implementsPricePolicy } from '../utilities/deep-price-policy.utility';
import { DeepAdmissionLimitsService } from './deep-admission-limits.service';
import { DeepJobEventsService } from './deep-job-events.service';
import { DeepPlannerLimitsService } from './deep-planner-limits.service';
import type { ResearchJob } from '../../../generated/prisma';
import type { DeepJobSettleDecision, DeepJobSettleFacts } from '../types/deep-job-money.types';

/**
 * The ONE place an ended job's count and price are settled with auth-service. Every end path calls
 * `settle` (finalize, a cancel of a job nobody holds, the report write-back) and the retry loop calls it
 * for whatever is still owed, so there is no second code path that could settle differently.
 *
 * Never lost, never doubled: the decision is a pure function of the saved row (`settleDecisionOf`), auth-service
 * is idempotent on the job's request key, and `settledAt` is written only after auth-service answered. A
 * crash or an outage after the answer and before the write repeats the same call, which changes nothing.
 */
@Injectable()
export class DeepJobSettlementService {
  private readonly logger = new Logger(DeepJobSettlementService.name);

  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly allowance: DeepAllowanceClient,
    @Optional() private readonly events?: DeepJobEventsService,
    @Optional() private readonly limits?: DeepAdmissionLimitsService,
    @Optional() private readonly ledger?: DeepJobLedgerService,
    @Optional() private readonly money?: DeepJobMoneyService,
    @Optional() private readonly reportCharges?: ResearchJobReportChargeRepository,
    @Optional() private readonly planner?: DeepPlannerLimitsService,
  ) {}

  /** True when nothing is owed any more (settled now, before, or never owed). False: try again later. */
  async settle(jobId: string): Promise<boolean> {
    const job = await this.jobs.findById(jobId);
    if (job === null) {
      return true;
    }
    if (job.settledAt === null && !implementsPricePolicy(job.pricePolicyVersion)) {
      // Not a failed try: the row is not stamped, so the image that can settle it finds it as it was.
      this.logger.warn(
        `research.deep settle left job=${job.id}: price rule ${String(job.pricePolicyVersion)} is not run by this image`,
      );
      return false;
    }
    const told = await this.attempt(job);
    if (told === DeepSettleTell.RETRY) {
      await this.jobs.noteSettleTry(job.id, new Date());
    }
    return told === DeepSettleTell.SENT || told === DeepSettleTell.UNKNOWN;
  }

  /**
   * The retry round: every ended job still owed, the longest-waiting first. A job auth-service refuses on its
   * own does not hold up the others: it is stamped (so it moves behind the ones not tried yet) and the round
   * goes on. Only an outage of auth-service itself stops the round.
   */
  async retryOwed(): Promise<number> {
    const batch = this.limits?.current().settlementBatch ?? 25;
    let settled = 0;
    for (const job of await this.jobs.unsettled(batch)) {
      const told = await this.attempt(job);
      if (told === DeepSettleTell.OUTAGE) {
        break;
      }
      if (told === DeepSettleTell.RETRY) {
        await this.jobs.noteSettleTry(job.id, new Date());
        continue;
      }
      settled += 1;
    }
    return settled;
  }

  /** Settles one row. SENT and UNKNOWN mean nothing is owed any more; RETRY and OUTAGE leave it owed. */
  private async attempt(found: ResearchJob): Promise<DeepSettleTell> {
    if (found.settledAt !== null) {
      return DeepSettleTell.SENT;
    }
    const first = settleDecisionOf(found);
    if (first === null || (await this.awaitsReportCost(found, first))) {
      return DeepSettleTell.RETRY;
    }
    const job = await this.closed(found);
    const decision = settleDecisionOf(job);
    if (decision === null) {
      return DeepSettleTell.RETRY;
    }
    const { settlement } = decision;
    const told = owesNothing(job) ? DeepSettleTell.SENT : await this.tell(job, decision);
    if (told === DeepSettleTell.RETRY || told === DeepSettleTell.OUTAGE) {
      return told;
    }
    await this.markDone(job, settlement, told);
    return told;
  }

  /**
   * True while a delivered report has a call whose cost chat-service has not told yet: settled now, its cost would be
   * lost to the job. Only for a time; then the call is closed as nobody's and the platform carries it.
   */
  private async awaitsReportCost(
    job: ResearchJob,
    { settlement }: DeepJobSettleDecision,
  ): Promise<boolean> {
    if (
      this.reportCharges === undefined ||
      settlement !== DeepResearchSettlement.CONSUME ||
      this.ledger?.appliesTo(job) !== true
    ) {
      return false;
    }
    const wait = (this.planner?.current() ?? DEFAULT_DEEP_PLANNER_LIMITS).reportBookingWaitMinutes;
    const ended = (job.finishedAt ?? job.updatedAt).getTime();
    if (Date.now() - ended >= wait * MS_PER_MINUTE) {
      return false;
    }
    const open = await this.reportCharges.countHeld(job.id);
    if (open > 0) {
      this.logger.warn(
        `research.deep settle waits job=${job.id} for the cost of ${String(open)} report calls`,
      );
    }
    return open > 0;
  }

  /** A ledger job with its booking ended, read again: a call booked since the job was first read is in its cost. */
  private async closed(job: ResearchJob): Promise<ResearchJob> {
    if (this.ledger?.appliesTo(job) !== true) {
      return job;
    }
    await this.ledger.closeOpen(job.id);
    return (await this.jobs.findById(job.id)) ?? job;
  }

  /** Writes `settledAt` once; the one winner logs and audits. */
  private async markDone(
    job: ResearchJob,
    settlement: DeepResearchSettlement,
    told: DeepSettleTell,
  ): Promise<void> {
    if (!(await this.jobs.markSettled(job.id, new Date()))) {
      return;
    }
    this.logger.log(`research.deep settled job=${job.id} settlement=${settlement}`);
    if (told === DeepSettleTell.SENT && !owesNothing(job)) {
      this.events?.audit(
        job,
        settlement === DeepResearchSettlement.CONSUME
          ? DeepJobAuditEvent.CHARGE
          : DeepJobAuditEvent.REFUND,
      );
    }
  }

  /**
   * What a newer price rule is settled on: the rule, why the job ended and what each part used. An older auth-service
   * refuses the fields, so a job of the older rules sends none.
   */
  private async factsFor(
    job: ResearchJob,
    { cause }: DeepJobSettleDecision,
  ): Promise<DeepJobSettleFacts> {
    if (!hasNewerPricePolicy(job.pricePolicyVersion)) {
      return {};
    }
    const { pricePolicyVersion } = job;
    if (cause === null || this.money === undefined) {
      return { pricePolicyVersion };
    }
    return {
      pricePolicyVersion,
      cause,
      lines: await this.money.linesOf(job),
      ...(cause === DeepResearchSettleCause.CANCELLED_BY_OWNER && job.finishedAt !== null
        ? { cancelledAt: job.finishedAt.toISOString() }
        : {}),
    };
  }

  /** Tells auth-service what the job came to. */
  private async tell(job: ResearchJob, decision: DeepJobSettleDecision): Promise<DeepSettleTell> {
    const { settlement } = decision;
    if (job.requestKey === null) {
      return DeepSettleTell.SENT;
    }
    try {
      await this.allowance.settle({
        userId: job.userId,
        requestId: job.requestKey,
        settlement,
        // What the job cost the platform: a bought budget gets back what it did not use (ADR-311). Ignored otherwise.
        ...(settlement === DeepResearchSettlement.CONSUME
          ? { spentMicroUsd: Number(job.costMicroUsd) }
          : {}),
        ...(settlement === DeepResearchSettlement.CONSUME
          ? await this.factsFor(job, decision)
          : {}),
      });
      return DeepSettleTell.SENT;
    } catch (error) {
      if (error instanceof DeepAllowanceUnknownRequestError) {
        // Nothing to consume: stop asking (a loop would never end) and make it loud.
        this.logger.error(
          `research.deep settle ALERT unknown request job=${job.id} settlement=${settlement}: auth-service has no admission`,
        );
        return DeepSettleTell.UNKNOWN;
      }
      if (error instanceof DeepAllowanceUnavailableError && error.outage) {
        this.logger.warn(
          `research.deep settle deferred job=${job.id} settlement=${settlement}: ${describeErrorForLog(error)}`,
        );
        return DeepSettleTell.OUTAGE;
      }
      // Only this job was refused: it stays owed, moves behind the others, and is loud so someone looks.
      this.logger.error(
        `research.deep settle keeps failing job=${job.id} settlement=${settlement}: ${describeErrorForLog(error)}`,
      );
      return DeepSettleTell.RETRY;
    }
  }
}
