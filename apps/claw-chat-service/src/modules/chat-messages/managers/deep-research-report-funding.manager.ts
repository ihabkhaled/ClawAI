import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  type DeepResearchReportCallAnswer,
  DeepResearchReportCallOutcome,
  DeepResearchReportCallRefusal,
  type DeepResearchReportCallRequest,
  type DeepResearchReportFundingAnswer,
  type DeepResearchReportModel,
} from '@claw/shared-types';

import { BusinessException, DeepResearchModelCallError } from '../../../common/errors';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { DeepResearchFundingClient } from '../clients/deep-research-funding.client';
import {
  DEEP_RESEARCH_BOOKINGS_PREFIX,
  DEEP_RESEARCH_JOB_MONEY_SPENT_CODE,
  DEEP_RESEARCH_MAX_PRICED_MODELS,
  DEEP_RESEARCH_MIN_SECTION_OUTPUT_TOKENS,
} from '../constants/deep-research.constants';
import { DEEP_RESEARCH_GRANT_NOT_SEEN } from '../constants/deep-research-report-funding.constants';
import type {
  DeepResearchCallEnd,
  DeepResearchFundedCall,
  DeepResearchFundedCallInput,
  DeepResearchFundedJob,
  DeepResearchPendingBookings,
  DeepResearchPendingEnd,
} from '../types/deep-research-report-funding.types';
import { readPendingBookings } from '../utilities/deep-research-bookings.utility';
import { issueJobFunding } from '../utilities/deep-research-job-funding.utility';
import { sleep } from '../utilities/deep-research-sleep.utility';
import { normalizePaygProvider } from '../utilities/payg-metering.utility';

/**
 * Lets a Deep research job with an accepted limit pay for its own report. Every call is granted by research-service
 * first and booked there after; the person's allowance and credit are never asked. How a call ended is written down
 * before the call leaves, so a writer that dies or cannot reach research-service loses no cost: the next run, or the
 * end of the report, sends it. The writer's lock makes one run at a time the owner of a job's list.
 */
@Injectable()
export class DeepResearchReportFundingManager {
  private readonly logger = new Logger(DeepResearchReportFundingManager.name);

  constructor(
    private readonly client: DeepResearchFundingClient,
    private readonly redis: RedisService,
  ) {}

  /** What is left and each model's prices, under chat's own provider names. Null when the job pays for nothing. */
  async terms(
    job: DeepResearchFundedJob,
    models: readonly DeepResearchReportModel[],
  ): Promise<DeepResearchReportFundingAnswer | null> {
    const answer = await this.client.terms(
      job.jobId,
      {
        userId: job.userId,
        models: models.slice(0, DEEP_RESEARCH_MAX_PRICED_MODELS).map(({ provider, model }) => ({
          provider: normalizePaygProvider(provider),
          model,
        })),
      },
      job.timeoutMs,
    );
    if (answer?.waiting !== true) {
      return null;
    }
    return {
      ...answer,
      models: models.flatMap(({ provider, model }) => {
        const name = normalizePaygProvider(provider);
        const rate = answer.models.find((row) => row.provider === name && row.model === model);
        return rate === undefined ? [] : [{ ...rate, provider }];
      }),
    };
  }

  /**
   * Asks the job to pay for one call. No money left is a limit, like a spent allowance; a model without a price is a
   * model that cannot write, so another one is tried; a job that no longer waits stops the writer. The question is
   * written down before it is asked: the money is held there even when the answer is lost, and must go back.
   */
  async open(
    job: DeepResearchFundedJob,
    call: DeepResearchFundedCallInput,
  ): Promise<DeepResearchFundedCall> {
    const asked = {
      operationId: randomUUID(),
      provider: normalizePaygProvider(call.provider),
      model: call.model,
    };
    const { operationId } = asked;
    await this.remember(job, operationId, DEEP_RESEARCH_GRANT_NOT_SEEN);
    let mayBeHeld = true;
    try {
      const { answer, repeated } = await this.ask(job, {
        userId: job.userId,
        ...asked,
        promptTokens: call.promptTokens,
        maxOutputTokens: call.maxOutputTokens,
        minOutputTokens: Math.min(call.maxOutputTokens, DEEP_RESEARCH_MIN_SECTION_OUTPUT_TOKENS),
        ...(job.lineKey === undefined ? {} : { lineKey: job.lineKey }),
      });
      if (!answer.granted) {
        // A repeated question may be refused although the first one was granted.
        mayBeHeld = repeated;
        throw this.refused(answer.refusal);
      }
      const { grant } = answer;
      const funding = issueJobFunding({ grant, jobId: job.jobId, ...asked }, call.provider);
      await this.change(job, (all) => {
        all.delete(operationId);
        all.set(grant.grantId, { outcome: DeepResearchReportCallOutcome.UNUSABLE });
      });
      return { funding, grantId: grant.grantId };
    } catch (error: unknown) {
      await (mayBeHeld
        ? this.send(job, operationId, DEEP_RESEARCH_GRANT_NOT_SEEN)
        : this.forget(job, operationId));
      throw error;
    }
  }

  /** Asks once more when no answer came: the same name gets the same grant. */
  private async ask(
    job: DeepResearchFundedJob,
    request: DeepResearchReportCallRequest,
  ): Promise<{ answer: DeepResearchReportCallAnswer; repeated: boolean }> {
    try {
      const answer = await this.client.open(job.jobId, request, job.timeoutMs);
      return { answer, repeated: false };
    } catch (error: unknown) {
      this.logger.warn(
        `ask: job ${job.jobId} no answer, asked again - ${error instanceof Error ? error.message : 'error'}`,
      );
      const answer = await this.client.open(job.jobId, request, job.timeoutMs);
      return { answer, repeated: true };
    }
  }

  /** Books how a call ended. Never throws: what cannot be booked now is kept and sent again. */
  async close(
    job: DeepResearchFundedJob,
    { grantId }: DeepResearchFundedCall,
    end: DeepResearchCallEnd,
  ): Promise<void> {
    await this.remember(job, grantId, end);
    await this.send(job, grantId, end);
  }

  /** Sends every end not booked yet. True when nothing is left. Never throws. */
  async flush(job: DeepResearchFundedJob): Promise<boolean> {
    let left = 0;
    for (const [id, end] of await this.pending(job.jobId)) {
      left += (await this.send(job, id, end)) ? 0 : 1;
    }
    return left === 0;
  }

  /** After the report is delivered: tries a few more times, further apart. Then the platform carries what is left. */
  async settleLater(
    job: DeepResearchFundedJob,
    retry: { retries: number; delayMs: number },
  ): Promise<void> {
    for (let attempt = 1; attempt <= retry.retries; attempt += 1) {
      if (await this.flush(job)) {
        return;
      }
      await sleep(retry.delayMs * attempt);
    }
    if (!(await this.flush(job))) {
      this.logger.error(`settleLater: job ${job.jobId} has report calls that could not be booked`);
    }
  }

  private async send(
    job: DeepResearchFundedJob,
    id: string,
    { byOperation, ...end }: DeepResearchPendingEnd,
  ): Promise<boolean> {
    const name = byOperation === true ? { operationId: id } : { grantId: id };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        // A refusal is final (logged by the client): keeping it would only repeat it.
        await this.client.close(job.jobId, { userId: job.userId, ...name, ...end }, job.timeoutMs);
        await this.forget(job, id);
        return true;
      } catch (error: unknown) {
        this.logger.warn(
          `send: job ${job.jobId} grant ${id} outcome ${end.outcome} not booked - ${error instanceof Error ? error.message : 'error'}`,
        );
      }
    }
    return false;
  }

  private refused(refusal: DeepResearchReportCallRefusal): Error {
    return refusal === DeepResearchReportCallRefusal.NO_ROOM
      ? new BusinessException(
          "The job's money for the report is used up.",
          DEEP_RESEARCH_JOB_MONEY_SPENT_CODE,
          HttpStatus.PAYMENT_REQUIRED,
        )
      : new DeepResearchModelCallError(
          `the job does not pay for this call (${refusal})`,
          refusal === DeepResearchReportCallRefusal.NOT_WAITING,
        );
  }

  private async pending(jobId: string): Promise<DeepResearchPendingBookings> {
    try {
      return readPendingBookings(
        await this.redis.getClient().get(`${DEEP_RESEARCH_BOOKINGS_PREFIX}${jobId}`),
      );
    } catch (error: unknown) {
      this.logger.warn(`pending: job ${jobId} - ${String(error)}`);
      return new Map();
    }
  }

  private remember(
    job: DeepResearchFundedJob,
    id: string,
    end: DeepResearchPendingEnd,
  ): Promise<void> {
    return this.change(job, (all) => all.set(id, end));
  }

  private forget(job: DeepResearchFundedJob, id: string): Promise<void> {
    return this.change(job, (all) => all.delete(id));
  }

  /** Best effort: without Redis a call is still booked at once, only a failed booking is not sent again. */
  private async change(
    { jobId, keepMs }: DeepResearchFundedJob,
    edit: (all: DeepResearchPendingBookings) => unknown,
  ): Promise<void> {
    const key = `${DEEP_RESEARCH_BOOKINGS_PREFIX}${jobId}`;
    const all = await this.pending(jobId);
    edit(all);
    try {
      const client = this.redis.getClient();
      await (all.size === 0
        ? client.del(key)
        : client.set(key, JSON.stringify([...all.entries()]), 'EX', Math.ceil(keepMs / 1000)));
    } catch (error: unknown) {
      this.logger.warn(`change: job ${jobId} - ${String(error)}`);
    }
  }
}
