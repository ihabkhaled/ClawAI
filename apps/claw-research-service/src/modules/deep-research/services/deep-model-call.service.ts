import { Injectable, Logger, Optional } from '@nestjs/common';

import { sha256Hex } from '../../../common/utilities/hash.utility';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { ResearchGovernanceSettingsService } from '../../governance/services/research-governance-settings.service';
import { runLedgerKey } from '../../governance/utilities/spend-cost.utility';
import { ClaimModelClient } from '../../validation/clients/claim-model.client';
import { ClaimModelLedgerRepository } from '../../validation/repositories/claim-model-ledger.repository';
import {
  addModelCall,
  modelCostMicroUsd,
  NO_MODEL_SPEND,
} from '../../validation/utilities/claim-model-cost.utility';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { committedMicroUsdOf } from '../utilities/deep-job-limits.utility';
import { DeepJobLedgerService } from './deep-job-ledger.service';
import { DEEP_MODEL_CHARS_PER_TOKEN_UPPER } from '../constants/deep-planner.constants';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import type { ResearchJob } from '../../../generated/prisma';
import type { ClaimModelReply, ClaimModelSpend } from '../../validation/types/claim-model.types';
import type {
  DeepModelCallInput,
  DeepModelCallResult,
  DeepModelSession,
  DeepPlannerLimits,
} from '../types/deep-planner.types';

/**
 * The one way a Deep research step (planner, notes, gaps) dials an admin-picked platform model. It uses the same
 * mechanism as the claim comparison: the role's first model this service can dial, its own published prices, the
 * connector's key, and the worst case of every call HELD on the job's cost-ledger row before the call (under the
 * platform's daily model limit and the owner's monthly research budget). The real cost is booked right after, on
 * the ledger and on the job, so it counts inside the job's own money cap. Empty role, an unpriced model, a worst
 * case over a cap or a refused hold all give null: the step is skipped, never a failure. Never logs a prompt, a
 * reply or a key.
 */
@Injectable()
export class DeepModelCallService {
  private readonly logger = new Logger(DeepModelCallService.name);

  constructor(
    private readonly client: ClaimModelClient,
    private readonly ledger: ClaimModelLedgerRepository,
    private readonly governance: ResearchGovernanceSettingsService,
    private readonly jobs: ResearchJobRepository,
    private readonly evidence: ResearchJobEvidenceRepository,
    @Optional() private readonly charges?: DeepJobLedgerService,
  ) {}

  /** The role's model, priced and with its key; null = the step of that role is off. */
  async open(
    job: Pick<ResearchJob, 'runId'>,
    role: string,
    lookupTimeoutMs: number,
  ): Promise<DeepModelSession | null> {
    const candidate = await this.client.candidate(lookupTimeoutMs, role);
    if (candidate === null) {
      return null;
    }
    const choice = await this.client.choice(candidate, lookupTimeoutMs);
    if (choice === null) {
      return null;
    }
    const connection = await this.client.connection(choice.connector, lookupTimeoutMs);
    return connection === null ? null : { choice, connection, ledgerKey: runLedgerKey(job.runId) };
  }

  /** One call. Null when it may not be made or gave nothing; the job's cost is already booked when it returns. */
  async call(
    job: ResearchJob,
    session: DeepModelSession,
    input: DeepModelCallInput,
    limits: Pick<DeepPlannerLimits, 'modelCallCapMicroUsd'>,
  ): Promise<DeepModelCallResult | null> {
    const worst = modelCostMicroUsd(
      session.choice,
      Math.ceil((input.system.length + input.user.length) / DEEP_MODEL_CHARS_PER_TOKEN_UPPER),
      input.maxOutputTokens,
    );
    const charges = this.charges?.appliesTo(job) === true ? this.charges : undefined;
    // A ledger job's room is decided by the hold itself: only it knows the share of each price line.
    const fits = charges !== undefined || (await this.fitsJobCap(job, worst));
    if (worst > limits.modelCallCapMicroUsd || !fits) {
      this.logger.log(`research.deep model call skipped job=${job.id} reason=cap`);
      return null;
    }
    // The same job and prompt give the same id, so a restarted worker never pays twice.
    const operationId = `m:${sha256Hex(`${input.system}\n${input.user}`).slice(0, 32)}`;
    if (
      !(await this.holdBoth(job, session, worst, charges, { operationId, lineKey: input.lineKey }))
    ) {
      return null;
    }
    let [spend, reply]: [ClaimModelSpend, ClaimModelReply | null] = [NO_MODEL_SPEND, null];
    try {
      reply = await this.client.complete(
        session.choice,
        session.connection,
        { system: input.system, user: input.user },
        input.timeoutMs,
        input.maxOutputTokens,
      );
      spend = addModelCall(
        spend,
        session.choice,
        { system: input.system, user: input.user },
        reply,
        input.maxOutputTokens,
      );
      return { content: reply.content, spend };
    } finally {
      await this.book(job, session, worst, spend, charges === undefined);
      await this.endCharge(job, operationId, worst, { reply, spend }, charges);
    }
  }

  /** The job's own hold first (ledger jobs), then the platform's daily and monthly limits. */
  private async holdBoth(
    job: ResearchJob,
    session: DeepModelSession,
    worst: number,
    charges: DeepJobLedgerService | undefined,
    { operationId, lineKey }: { operationId: string; lineKey: string | undefined },
  ): Promise<boolean> {
    if (
      charges !== undefined &&
      (await charges.open(job, operationId, worst, lineKey)) !== DeepJobHoldResult.HELD
    ) {
      this.logger.log(`research.deep model call skipped job=${job.id} reason=cap`);
      return false;
    }
    if (await this.hold(job, session, worst)) {
      return true;
    }
    await charges?.release(job, operationId);
    return false;
  }

  /**
   * The client never throws for a provider's fault, it answers without content. Not sent or refused: nothing is owed.
   * Sent with no usable answer: it may be billed, so it stays unknown and is not the owner's to pay.
   */
  private async endCharge(
    job: ResearchJob,
    operationId: string,
    worst: number,
    { reply, spend }: { reply: ClaimModelReply | null; spend: DeepModelCallResult['spend'] },
    charges: DeepJobLedgerService | undefined,
  ): Promise<void> {
    if (reply?.sent === false) {
      await charges?.release(job, operationId);
    } else if (typeof reply?.content !== 'string') {
      await charges?.unknown(job, operationId, reply === null ? worst : spend.costMicroUsd);
    } else {
      await charges?.settle(job, operationId, spend.costMicroUsd);
    }
  }

  /** What the job may still spend on a model: its money cap less what it has spent (null cap = no limit). */
  private async fitsJobCap(job: ResearchJob, worstMicroUsd: number): Promise<boolean> {
    const fresh = (await this.jobs.findById(job.id)) ?? job;
    return (
      fresh.maxCostMicroUsd === null ||
      BigInt(committedMicroUsdOf(fresh) + worstMicroUsd) <= fresh.maxCostMicroUsd
    );
  }

  private async hold(job: ResearchJob, session: DeepModelSession, worst: number): Promise<boolean> {
    const { settings, plans } = await this.governance.current();
    if (settings.claimCheckDailyCapMicroUsd <= 0) {
      return false;
    }
    const refused = await this.ledger.hold({
      userId: job.userId,
      ledgerKey: session.ledgerKey,
      worstCaseMicroUsd: worst,
      dailyCapMicroUsd: settings.claimCheckDailyCapMicroUsd,
      planBudgets: new Map(plans.map((plan) => [plan.planSlug, plan.monthlyBudgetMicroUsd])),
      now: new Date(),
    });
    if (refused !== null) {
      this.logger.log(`research.deep model call skipped job=${job.id} reason=${refused}`);
    }
    return refused === null;
  }

  /** The real cost on the ledger and the job; a failure leaves the hold to expire and logs the amount. */
  private async book(
    job: ResearchJob,
    session: DeepModelSession,
    held: number,
    spend: DeepModelCallResult['spend'],
    /** False when the job's charge ledger books the cost, so it is not added twice. */
    addToJob: boolean,
  ): Promise<void> {
    try {
      await this.ledger.settle(session.ledgerKey, held, spend);
      if (addToJob && spend.costMicroUsd > 0) {
        await this.evidence.addCost(job.id, spend.costMicroUsd);
      }
    } catch (error) {
      this.logger.error(
        `research.deep model cost not booked job=${job.id} costMicroUsd=${String(spend.costMicroUsd)}: ${describeErrorForLog(error)}`,
      );
    }
  }
}
