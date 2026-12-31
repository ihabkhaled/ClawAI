import { randomUUID } from 'node:crypto';

import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import type { DeepResearchExtendRefusal, DeepResearchExtendResult } from '@claw/shared-types';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { type ResearchJob, ResearchJobStatus } from '../../../generated/prisma';
import { utcMonthStart } from '../../governance/utilities/spend-cost.utility';
import { DeepAllowanceClient } from '../clients/deep-allowance.client';
import { DEEP_SECOND_LIMIT_KEY_PREFIX } from '../constants/deep-admission.constants';
import { DeepJobApprovalResult } from '../enums/deep-job-approval-result.enum';
import { DeepJobAuditEvent } from '../enums/deep-job-audit-event.enum';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepAllowanceUnavailableError } from '../errors/deep-allowance-unavailable.error';
import { ResearchJobPauseRepository } from '../repositories/research-job-pause.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepAdmissionLimitsService } from '../services/deep-admission-limits.service';
import { DeepJobEventsService } from '../services/deep-job-events.service';
import { DeepJobNoticeService } from '../services/deep-job-notice.service';
import { DeepResearchSettingsService } from '../services/deep-research-settings.service';
import { DeepWorkerLimitsService } from '../services/deep-worker-limits.service';
import type {
  DeepJobPauseRef,
  DeepJobTopUpOutcome,
  DeepPlatformLimit,
} from '../types/deep-job-pause.types';
import { DEFAULT_DEEP_ADMISSION_LIMITS } from '../utilities/deep-admission-limits.utility';
import { leaseUntilFor } from '../utilities/deep-job-limits.utility';
import {
  hasAcceptedLimit,
  newOptionCapsOf,
  pauseRefOf,
  secondLimitAddOf,
} from '../utilities/deep-job-pause.utility';
import { redirectedPlanState } from '../utilities/deep-job-plan-state.utility';
import { readDeepOwnerPauseRules } from '../utilities/deep-owner-pause.utility';
import { readDeepJobRunLimits } from '../utilities/deep-job-run-limits.utility';
import { stopReasonOf } from '../utilities/deep-stop-reason.utility';
import { DEFAULT_DEEP_WORKER_LIMITS } from '../utilities/deep-worker-limits.utility';
import { DeepJobFinalizeManager } from './deep-job-finalize.manager';

/**
 * A job that used the limit its owner accepted waits here: no worker, no spending. The owner adds money, finishes or
 * cancels; with no answer in time it finishes from what it has. Silence never spends: more money moves only by the
 * owner's approval, or by the second limit they accepted at the start.
 */
@Injectable()
export class DeepJobPauseManager {
  private readonly logger = new Logger(DeepJobPauseManager.name);

  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly pauses: ResearchJobPauseRepository,
    private readonly finalizer: DeepJobFinalizeManager,
    private readonly allowance: DeepAllowanceClient,
    private readonly settings: DeepResearchSettingsService,
    private readonly events: DeepJobEventsService,
    @Optional() private readonly reader?: CachedSettingsReader,
    @Optional() private readonly workerLimits?: DeepWorkerLimitsService,
    @Optional() private readonly admissionLimits?: DeepAdmissionLimitsService,
    @Optional() private readonly notices?: DeepJobNoticeService,
  ) {}

  /** The worker's job used its limit: it waits for its owner, or goes on to the second limit they accepted. */
  async atLimit(job: ResearchJob, leaseToken: string): Promise<void> {
    const second = secondLimitAddOf(job);
    const stopped = await this.pauses.stopAtLimit(
      {
        jobId: job.id,
        leaseToken,
        pauseId: randomUUID(),
        decisionHours: readDeepJobRunLimits(this.reader).budgetDecisionHours,
        topUp:
          second === null
            ? null
            : { key: `${DEEP_SECOND_LIMIT_KEY_PREFIX}${job.id}`, addMicroUsd: second },
      },
      await this.platformLimit(),
    );
    const current = await this.jobs.findById(job.id);
    if (current === null) {
      return;
    }
    if (!stopped) {
      await this.endInstead(current, leaseToken);
      return;
    }
    const goesOn = current.status === ResearchJobStatus.EXTENDING;
    this.logger.log(`research.deep at its limit job=${job.id} second=${String(goesOn)}`);
    if (goesOn) {
      await this.ask(current);
      return;
    }
    this.announcePause(current);
  }

  /**
   * The holder of the job lets go of it for its owner, between two slices. Refused when a cancel or a finish came in
   * between (that is carried out here) or the job's time ran out (it is given back, and ends as usual).
   */
  async stopForOwner(job: ResearchJob, leaseToken: string): Promise<void> {
    const stopped = await this.pauses.stopForOwner({
      jobId: job.id,
      leaseToken,
      pauseId: randomUUID(),
      maxHours: readDeepOwnerPauseRules(this.reader).maxHours,
    });
    if (stopped) {
      this.logger.log(`research.deep paused by its owner job=${job.id}`);
      this.events.audit(job, DeepJobAuditEvent.PAUSE);
      return;
    }
    const current = await this.jobs.findById(job.id);
    if (current !== null) {
      await this.endInstead(current, leaseToken);
    }
  }

  /** The owner's wish: a job nobody holds pauses at once, a held one at the end of its slice. */
  async requestOwnerPause(job: ResearchJob): Promise<boolean> {
    const { maxPauses } = readDeepOwnerPauseRules(this.reader);
    if (!(await this.pauses.requestOwnerPause(job.id, job.userId, maxPauses))) {
      return false;
    }
    const { settings } = await this.settings.current();
    const leaseToken = randomUUID();
    const now = new Date();
    const free = await this.jobs.claimById(
      job.id,
      leaseToken,
      now,
      leaseUntilFor(
        settings.searchIntervalMs,
        now,
        this.workerLimits?.current() ?? DEFAULT_DEEP_WORKER_LIMITS,
      ),
    );
    if (free !== null) {
      await this.stopForOwner(free, leaseToken);
    }
    return true;
  }

  /** The owner goes on, with a new focus or as planned. False when the pause was already decided another way. */
  async resumeOwner(job: ResearchJob, focus: string | null = null): Promise<boolean> {
    const ref = pauseRefOf(job);
    const redirect = focus === null ? null : { focus, planState: redirectedPlanState(job) };
    const resumed = ref !== null && (await this.pauses.resumeOwner(ref, redirect));
    if (resumed) {
      this.events.audit(
        job,
        redirect === null ? DeepJobAuditEvent.RESUME : DeepJobAuditEvent.REDIRECT,
      );
    }
    return resumed;
  }

  /** The owner's approval. One pause takes one approval; the money moves at auth-service under the pause's own key. */
  async approve(job: ResearchJob, addMicroUsd: number): Promise<DeepJobTopUpOutcome> {
    const ref = pauseRefOf(job);
    const result =
      ref === null
        ? DeepJobApprovalResult.DECIDED
        : await this.pauses.approve(
            ref,
            { key: ref.pauseId, addMicroUsd },
            await this.platformLimit(),
          );
    if (result !== DeepJobApprovalResult.ACCEPTED) {
      const noRoom = result === DeepJobApprovalResult.NO_ROOM;
      return { accepted: false, noRoom, refusal: null };
    }
    const current = await this.jobs.findById(job.id);
    const answer = current === null ? null : await this.ask(current);
    const refusal = answer === null || answer.applied ? null : answer.refusal;
    return { accepted: true, noRoom: false, refusal };
  }

  /** Ends the pause with the report from what was found. False when it was already decided another way. */
  finish(
    job: ResearchJob,
    reason: DeepJobStopReason.FINISHED_BY_USER | DeepJobStopReason.COST_CAP,
  ): Promise<boolean> {
    return this.end(job, reason);
  }

  /** Cancels a paused job; a top-up still being asked is given back whole by auth-service when the job settles. */
  cancel(job: ResearchJob): Promise<boolean> {
    return this.end(job, null);
  }

  private async platformLimit(): Promise<DeepPlatformLimit> {
    const { settings } = await this.settings.current();
    return {
      limitMicroUsd: settings.platformMonthlyBudgetMicroUsd,
      monthStart: utcMonthStart(new Date()),
    };
  }

  /**
   * Ends the pauses nobody answered in time and asks again about every top-up without an answer. One that is still
   * unanswered at the deadline is ended like any other pause, so no job waits for ever. Never throws.
   */
  async sweep(): Promise<void> {
    try {
      const batch = (this.admissionLimits?.current() ?? DEFAULT_DEEP_ADMISSION_LIMITS)
        .settlementBatch;
      for (const job of await this.pauses.listToEnd(batch)) {
        await this.endOverdue(job);
      }
      for (const job of await this.pauses.listExtending(batch)) {
        if ((await this.ask(job)) === null) {
          await this.endOverdue(job);
          // auth-service gives no answer: the others wait for the next round too.
          break;
        }
      }
    } catch (error) {
      this.logger.warn(`research.deep pause sweep failed: ${describeErrorForLog(error)}`);
    }
  }

  private async endOverdue(job: ResearchJob): Promise<void> {
    try {
      await (job.cancelRequested
        ? this.end(job, null)
        : this.end(
            job,
            // A lapsed owner pause ends as their own "finish now" does; a lapsed money question as the limit does.
            job.status === ResearchJobStatus.PAUSED_OWNER
              ? DeepJobStopReason.FINISHED_BY_USER
              : DeepJobStopReason.COST_CAP,
            true,
          ));
    } catch (error) {
      // The reason is on the row, so the worker ends it when the lease runs out.
      this.logger.warn(
        `research.deep pause not ended job=${job.id}: ${describeErrorForLog(error)}`,
      );
    }
  }

  private async end(
    job: ResearchJob,
    finishReason: DeepJobStopReason | null,
    overdueOnly = false,
  ): Promise<boolean> {
    const ref = pauseRefOf(job);
    if (ref === null) {
      return false;
    }
    const { settings } = await this.settings.current();
    const leaseToken = randomUUID();
    const leaseUntil = leaseUntilFor(
      settings.searchIntervalMs,
      new Date(),
      this.workerLimits?.current() ?? DEFAULT_DEEP_WORKER_LIMITS,
    );
    const taken = await this.pauses.take(ref, {
      leaseToken,
      leaseUntil,
      finishReason,
      overdueOnly,
    });
    const current = taken ? await this.jobs.findById(job.id) : null;
    if (current === null) {
      return false;
    }
    await this.finalizer.finalize(
      current,
      leaseToken,
      finishReason ?? DeepJobStopReason.CANCELLED_BY_USER,
    );
    return true;
  }

  /** The pause was refused: the lease is gone, or the owner asked to cancel or to finish a moment earlier. */
  private async endInstead(job: ResearchJob, leaseToken: string): Promise<void> {
    if (job.leaseToken !== leaseToken || !(job.cancelRequested || job.finishReason !== null)) {
      return;
    }
    await this.finalizer.finalize(
      job,
      leaseToken,
      job.cancelRequested ? DeepJobStopReason.CANCELLED_BY_USER : stopReasonOf(job.finishReason),
    );
  }

  /** Asks for the written-down top-up and applies the answer. Null = no answer: the job stays and is asked again. */
  private async ask(job: ResearchJob): Promise<DeepResearchExtendResult | null> {
    const ref = pauseRefOf(job);
    if (
      ref === null ||
      job.status !== ResearchJobStatus.EXTENDING ||
      job.topUpKey === null ||
      job.topUpMicroUsd === null ||
      !hasAcceptedLimit(job)
    ) {
      return null;
    }
    let answer: DeepResearchExtendResult;
    try {
      answer = await this.allowance.extend({
        userId: job.userId,
        requestId: job.requestKey,
        pauseId: ref.pauseId,
        approvalKey: job.topUpKey,
        addMicroUsd: Number(job.topUpMicroUsd),
        expectedTotalMicroUsd: Number(job.priceMicroUsd + job.topUpMicroUsd),
      });
    } catch (error) {
      if (!(error instanceof DeepAllowanceUnavailableError)) {
        throw error;
      }
      this.logger.warn(`research.deep top-up unanswered job=${job.id}: ${error.message}`);
      await this.pauses.noteAsked(ref);
      return null;
    }
    await (answer.applied ? this.resume(job, ref, answer) : this.refuse(job, ref, answer.refusal));
    return answer;
  }

  private async resume(
    job: ResearchJob,
    ref: DeepJobPauseRef,
    answer: Extract<DeepResearchExtendResult, { applied: true }>,
  ): Promise<void> {
    const resumed = await this.pauses.resume(ref, {
      totalMicroUsd: answer.totalBudgetMicroUsd,
      maxCostMicroUsd: answer.maxCostMicroUsd,
      optionCaps:
        answer.optionCaps === undefined ? null : newOptionCapsOf(job.optionCaps, answer.optionCaps),
    });
    const current = resumed ? await this.jobs.findById(job.id) : null;
    if (current !== null) {
      this.events.audit(current, DeepJobAuditEvent.TOP_UP);
      this.logger.log(`research.deep goes on under its new limit job=${job.id}`);
    }
  }

  private async refuse(
    job: ResearchJob,
    ref: DeepJobPauseRef,
    refusal: DeepResearchExtendRefusal,
  ): Promise<void> {
    if (!(await this.pauses.refuse(ref, randomUUID()))) {
      return;
    }
    this.logger.log(`research.deep top-up refused job=${job.id} refusal=${refusal}`);
    // The second limit is taken with nobody watching; an owner's own refused approval is answered on their screen.
    if (job.topUpKey?.startsWith(DEEP_SECOND_LIMIT_KEY_PREFIX) === true) {
      const current = await this.jobs.findById(job.id);
      if (current !== null) {
        this.announcePause(current);
      }
    }
  }

  /** The owner is told and the pause is audited, once per pause. */
  private announcePause(job: ResearchJob): void {
    this.events.audit(job, DeepJobAuditEvent.PAUSE);
    this.notices?.notifyPausedInBackground(job);
  }
}
