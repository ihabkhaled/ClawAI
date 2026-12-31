import { randomUUID } from 'node:crypto';

import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { DeepResearchExtendRefusal } from '@claw/shared-types';

import { BusinessException } from '../../../common/errors/business.exception';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { type ResearchJob, ResearchJobStatus } from '../../../generated/prisma';
import {
  DEEP_NO_CREDIT_OR_LIMIT_MESSAGE_KEY,
  DEEP_NOTHING_TO_FINISH_CODE,
  DEEP_NOTHING_TO_FINISH_MESSAGE_KEY,
  DEEP_PAUSE_DECIDED_CODE,
  DEEP_PAUSE_DECIDED_MESSAGE_KEY,
  DEEP_PAUSE_UNAVAILABLE_CODE,
  DEEP_PAUSE_UNAVAILABLE_MESSAGE_KEY,
} from '../constants/deep-admission.constants';
import {
  DEEP_JOB_REFUSAL_CODE_PREFIX,
  DEEP_JOB_REFUSAL_MESSAGE_KEY,
} from '../constants/deep-research.constants';
import type { FinishDeepJobDto, ResumeDeepJobDto, TopUpDeepJobDto } from '../dto/deep-job.dto';
import { DeepJobRefusal } from '../enums/deep-job-refusal.enum';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepJobFinalizeManager } from '../managers/deep-job-finalize.manager';
import { DeepJobPauseManager } from '../managers/deep-job-pause.manager';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import type { DeepJobDetail } from '../types/deep-research.types';
import { hasAcceptedLimit, pauseRefOf } from '../utilities/deep-job-pause.utility';
import {
  mayOwnerPause,
  mayRedirect,
  readDeepOwnerPauseRules,
} from '../utilities/deep-owner-pause.utility';
import { RUNNABLE_JOB_STATUSES } from '../utilities/deep-job-queries.utility';
import { refusalStatusOf } from '../utilities/deep-job-refusal.utility';
import { DEFAULT_DEEP_WORKER_LIMITS } from '../utilities/deep-worker-limits.utility';
import { DeepDisclosureService } from './deep-disclosure.service';
import { DeepResearchJobsService } from './deep-research-jobs.service';
import { DeepWorkerLimitsService } from './deep-worker-limits.service';

/**
 * The owner's answers to a job with an accepted limit: add money, finish now, pause or resume. Another user's job is a 404, and an
 * answer that comes too late, or to an older pause, is a 409 that changes nothing. A repeat of the same answer is safe.
 */
@Injectable()
export class DeepJobDecisionsService {
  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly views: DeepResearchJobsService,
    private readonly pauses: DeepJobPauseManager,
    private readonly finalizer: DeepJobFinalizeManager,
    @Optional() private readonly workerLimits?: DeepWorkerLimitsService,
    @Optional() private readonly reader?: CachedSettingsReader,
    @Optional() private readonly disclosure?: DeepDisclosureService,
  ) {}

  /** Stops the searching until the owner resumes. No money moves, and the pause has its own deadline. */
  async pause(userId: string, id: string): Promise<DeepJobDetail> {
    const job = await this.owned(userId, id);
    if (job.status === ResearchJobStatus.PAUSED_OWNER || job.ownerPauseRequested) {
      return this.views.get(userId, id);
    }
    const rules = readDeepOwnerPauseRules(this.reader);
    if (!mayOwnerPause(job, rules, Date.now()) || !(await this.pauses.requestOwnerPause(job))) {
      throw new BusinessException(
        DEEP_PAUSE_UNAVAILABLE_MESSAGE_KEY,
        DEEP_PAUSE_UNAVAILABLE_CODE,
        HttpStatus.CONFLICT,
      );
    }
    return this.views.get(userId, id);
  }

  /** Goes on where the job stopped. Allowed while the switch is off, so a paused job is never stuck. */
  async resume(userId: string, id: string, dto: ResumeDeepJobDto): Promise<DeepJobDetail> {
    const job = await this.owned(userId, id);
    if (this.isResumeRepeat(job, dto)) {
      return this.views.get(userId, id);
    }
    if (job.status !== ResearchJobStatus.PAUSED_OWNER || !this.answersThisPause(job, dto)) {
      throw this.alreadyDecided();
    }
    if (!(await this.pauses.resumeOwner(job, await this.newFocusOf(job, dto)))) {
      throw this.alreadyDecided();
    }
    return this.views.get(userId, id);
  }

  /** The new focus, once it may leave for the search services; null = the job goes on as planned. */
  private async newFocusOf(job: ResearchJob, dto: ResumeDeepJobDto): Promise<string | null> {
    if (dto.focus === undefined || dto.focus === job.focus) {
      return null;
    }
    if (!mayRedirect(job, readDeepOwnerPauseRules(this.reader))) {
      throw new BusinessException(
        DEEP_PAUSE_UNAVAILABLE_MESSAGE_KEY,
        DEEP_PAUSE_UNAVAILABLE_CODE,
        HttpStatus.CONFLICT,
      );
    }
    const input = { topic: job.topic, questions: job.questions, focus: dto.focus };
    this.disclosure?.assertStartAllowed(input, dto.disclosureConsent);
    // Written before the job moves: a worker may take it at once, and sends nothing without the record.
    await this.disclosure?.record(job, input, dto.disclosureConsent);
    return dto.focus;
  }

  /** The same resume once more: the job went on from exactly that pause and nothing has ended it since. */
  private isResumeRepeat(job: ResearchJob, dto: ResumeDeepJobDto): boolean {
    return (
      RUNNABLE_JOB_STATUSES.includes(job.status) &&
      job.finishReason === null &&
      !job.cancelRequested &&
      job.pauseId === dto.pauseId &&
      job.pauseRevision === dto.revision + 1 &&
      (dto.focus === undefined || dto.focus === job.focus)
    );
  }

  async topUp(userId: string, id: string, dto: TopUpDeepJobDto): Promise<DeepJobDetail> {
    const job = await this.owned(userId, id);
    if (this.isRepeat(job, dto)) {
      return this.views.get(userId, id);
    }
    this.assertAnswers(job, dto);
    const { accepted, noRoom, refusal } = await this.pauses.approve(job, dto.addMicroUsd);
    if (noRoom) {
      throw this.refused(DeepJobRefusal.PLATFORM_BUDGET, DEEP_JOB_REFUSAL_MESSAGE_KEY);
    }
    if (!accepted && !this.isRepeat(await this.owned(userId, id), dto)) {
      throw this.alreadyDecided();
    }
    if (refusal !== null) {
      throw this.topUpRefused(refusal);
    }
    return this.views.get(userId, id);
  }

  /** The job waits for exactly this answer, and the person saw the budget it leads to. */
  private assertAnswers(job: ResearchJob, dto: TopUpDeepJobDto): void {
    if (
      job.status !== ResearchJobStatus.PAUSED_BUDGET ||
      !this.answersThisPause(job, dto) ||
      Number(job.priceMicroUsd) + dto.addMicroUsd !== dto.expectedTotalMicroUsd
    ) {
      throw this.alreadyDecided();
    }
  }

  private topUpRefused(refusal: DeepResearchExtendRefusal): BusinessException {
    if (refusal === DeepResearchExtendRefusal.NOT_ALLOWED) {
      return this.refused(DeepJobRefusal.NOT_ON_PLAN, DEEP_JOB_REFUSAL_MESSAGE_KEY);
    }
    return refusal === DeepResearchExtendRefusal.NO_CREDIT ||
      refusal === DeepResearchExtendRefusal.LIMIT
      ? this.refused(DeepJobRefusal.NO_CREDIT_OR_LIMIT, DEEP_NO_CREDIT_OR_LIMIT_MESSAGE_KEY)
      : this.alreadyDecided();
  }

  /** The report from what was found so far. A job that is writing or over already does, or did, just that. */
  async finish(userId: string, id: string, dto: FinishDeepJobDto): Promise<DeepJobDetail> {
    const job = await this.owned(userId, id);
    if (pauseRefOf(job) !== null) {
      if (job.status === ResearchJobStatus.PAUSED_OWNER && job.queriesUsed === 0) {
        throw this.nothingToFinish();
      }
      if (
        !this.answersThisPause(job, dto) ||
        !(await this.pauses.finish(job, DeepJobStopReason.FINISHED_BY_USER))
      ) {
        throw this.alreadyDecided();
      }
    } else if (RUNNABLE_JOB_STATUSES.includes(job.status)) {
      await this.finishSearching(job, dto);
    }
    return this.views.get(userId, id);
  }

  /** Nobody holds a waiting job, so it ends here; a running one is ended by its worker, which starts no new paid call. */
  private async finishSearching(job: ResearchJob, dto: FinishDeepJobDto): Promise<void> {
    if (job.finishReason !== null) {
      return;
    }
    if (!hasAcceptedLimit(job) || dto.pauseId !== undefined) {
      throw this.alreadyDecided();
    }
    if (job.queriesUsed === 0) {
      throw this.nothingToFinish();
    }
    const reason = DeepJobStopReason.FINISHED_BY_USER;
    if (!(await this.jobs.requestFinish(job.id, job.userId, reason))) {
      throw this.alreadyDecided();
    }
    const leaseToken = randomUUID();
    const now = new Date();
    const { leaseMs } = this.workerLimits?.current() ?? DEFAULT_DEEP_WORKER_LIMITS;
    const free = await this.jobs.claimById(
      job.id,
      leaseToken,
      now,
      new Date(now.getTime() + leaseMs),
    );
    if (free !== null) {
      await this.finalizer.finalize(
        free,
        leaseToken,
        free.cancelRequested ? DeepJobStopReason.CANCELLED_BY_USER : reason,
      );
    }
  }

  private answersThisPause(job: ResearchJob, dto: FinishDeepJobDto): boolean {
    return job.pauseId === dto.pauseId && job.pauseRevision === dto.revision;
  }

  /** The same approval once more (a lost answer, a double click): its money is asked for, or already in the budget. */
  private isRepeat(job: ResearchJob, dto: TopUpDeepJobDto): boolean {
    const price = Number(job.priceMicroUsd);
    return (
      job.topUpKey === dto.pauseId &&
      job.topUpMicroUsd === BigInt(dto.addMicroUsd) &&
      dto.expectedTotalMicroUsd ===
        (job.status === ResearchJobStatus.EXTENDING ? price + dto.addMicroUsd : price)
    );
  }

  private async owned(userId: string, id: string): Promise<ResearchJob> {
    const job = await this.jobs.findOwned(id, userId);
    if (job === null) {
      throw new EntityNotFoundException('ResearchJob', id);
    }
    return job;
  }

  private nothingToFinish(): BusinessException {
    return new BusinessException(
      DEEP_NOTHING_TO_FINISH_MESSAGE_KEY,
      DEEP_NOTHING_TO_FINISH_CODE,
      HttpStatus.CONFLICT,
    );
  }

  private alreadyDecided(): BusinessException {
    return new BusinessException(
      DEEP_PAUSE_DECIDED_MESSAGE_KEY,
      DEEP_PAUSE_DECIDED_CODE,
      HttpStatus.CONFLICT,
    );
  }

  private refused(reason: DeepJobRefusal, messageKey: string): BusinessException {
    return new BusinessException(
      messageKey,
      `${DEEP_JOB_REFUSAL_CODE_PREFIX}${reason}`,
      refusalStatusOf(reason),
    );
  }
}
