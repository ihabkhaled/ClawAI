import { Injectable } from '@nestjs/common';
import { HighlightErrorCode, HighlightSourceKind } from '@claw/shared-types';

import {
  HighlightJobStatus,
  HighlightStageStatus,
  HighlightWorkUnitStatus,
  Prisma,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_NOT_CONTINUABLE_FAILURE_CODES } from '../constants/highlight-continue.constants';
import { HIGHLIGHT_ADMISSION_LOCK_PREFIX } from '../constants/highlight-job.constants';
import type {
  HighlightContinueRequest,
  HighlightContinueStageRun,
} from '../types/highlight-continue.types';
import {
  highlightHasOpenStage,
  highlightStageRunsToReopen,
} from '../utilities/highlight-continue.utility';
import { HighlightJobRepository } from './highlight-job.repository';

/** Thrown inside the transaction only, so that everything it already did is rolled back. */
class HighlightContinueRaced extends Error {}

/**
 * Puts a FAILED job back to QUEUED so the engine carries on from where it stopped (ADR-270
 * amendment): the job, its stage runs that failed and their failed units, in one transaction under
 * the user's admission lock. DONE units, the SOURCE asset and every charge stay as they are.
 */
@Injectable()
export class HighlightJobContinueRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: HighlightJobRepository,
  ) {}

  /** Null when the job was reopened, else the reason it was not (nothing was changed). */
  async reopen(request: HighlightContinueRequest): Promise<HighlightErrorCode | null> {
    try {
      return await this.prisma.$transaction((tx) => this.reopenLocked(tx, request));
    } catch (error: unknown) {
      return error instanceof HighlightContinueRaced
        ? HighlightErrorCode.HIGHLIGHT_INVALID_STATE
        : Promise.reject(error);
    }
  }

  /**
   * The same rows as `reopen` without the admission checks. False when the job is no longer FAILED
   * with a free lease (somebody else changed it), in which case nothing was written.
   */
  async reopenRows(tx: Prisma.TransactionClient, userId: string, jobId: string): Promise<boolean> {
    const runs = await tx.highlightStageRun.findMany({ where: { jobId } });
    const reopened = await tx.highlightJob.updateMany({
      where: this.continuable(userId, jobId),
      data: {
        status: HighlightJobStatus.QUEUED,
        failureCode: null,
        failureReasons: Prisma.DbNull,
        currentStage: null,
        // A fresh run budget: a job that timed out must not time out again at once.
        startedAt: null,
        finishedAt: null,
        sourceExpiresAt: null,
        clipsExpireAt: null,
        finishedEventPendingAt: null,
        resumeAt: null,
        pauseReason: null,
        // The poison counter starts again.
        staleClaims: 0,
      },
    });
    if (reopened.count !== 1) return false;
    const failed = highlightStageRunsToReopen(runs);
    await this.reopenStages(tx, jobId, failed);
    // The one rewind to a producer may be used once per run of the job; this is a new run.
    await tx.highlightStageRun.updateMany({
      where: { jobId, errorCode: HighlightErrorCode.HIGHLIGHT_ASSET_MISSING },
      data: { errorCode: null },
    });
    return true;
  }

  private async reopenLocked(
    tx: Prisma.TransactionClient,
    request: HighlightContinueRequest,
  ): Promise<HighlightErrorCode | null> {
    const { userId, jobId } = request;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${HIGHLIGHT_ADMISSION_LOCK_PREFIX}${userId}`}, 0))`;
    const job = await tx.highlightJob.findFirst({
      where: this.continuable(userId, jobId),
      select: { sourceKind: true, sourceUploadId: true, failureCode: true, createdAt: true },
    });
    if (job === null) return HighlightErrorCode.HIGHLIGHT_INVALID_STATE;
    // A retry through the wizard may have taken the kept file already.
    const lostUpload =
      String(job.sourceKind) === String(HighlightSourceKind.UPLOAD) && job.sourceUploadId === null;
    const runs = await tx.highlightStageRun.findMany({ where: { jobId } });
    if (lostUpload || this.wouldFailAgain(job.failureCode) || !highlightHasOpenStage(runs))
      return HighlightErrorCode.HIGHLIGHT_INVALID_STATE;
    // The same plan limits as a new job: running jobs, the day (a continue counts as a job), the
    // month (only when finishing would add the job to it) and stored clips.
    const usage = await this.jobs.usage(tx, userId, request.window);
    const limit = request.refuse(usage, job.createdAt < request.window.monthStart);
    if (limit !== null) return limit;
    const refund = await this.closeUnsentRefund(tx, jobId);
    if (refund !== null) return refund;
    // Somebody changed the job after the check: reject so the refund delete above is rolled back too.
    if (!(await this.reopenRows(tx, userId, jobId))) {
      return Promise.reject(new HighlightContinueRaced());
    }
    await tx.highlightJobContinue.create({ data: { userId, jobId } });
    return null;
  }

  private wouldFailAgain(failureCode: string | null): boolean {
    return failureCode !== null && HIGHLIGHT_NOT_CONTINUABLE_FAILURE_CODES.includes(failureCode);
  }

  /**
   * The refund row the database wrote when the job failed is removed only while no attempt was
   * booked on it (the refund service books an attempt BEFORE it calls auth), as one conditional
   * delete, so the refund service and this route can never both win. A row that was claimed or
   * finished stays and refuses the continue: the money is on its way back. The row is removed, not
   * closed, because the database enrols a job only when no row exists: a second failure of the
   * continued job must be refunded as well.
   */
  private async closeUnsentRefund(
    tx: Prisma.TransactionClient,
    jobId: string,
  ): Promise<HighlightErrorCode | null> {
    const removed = await tx.highlightJobRefund.deleteMany({
      where: { jobId, attempts: 0, completedAt: null },
    });
    if (removed.count > 0) return null;
    const remaining = await tx.highlightJobRefund.count({ where: { jobId } });
    return remaining === 0 ? null : HighlightErrorCode.HIGHLIGHT_INVALID_STATE;
  }

  /** Failed stage runs go back to PENDING and so do their failed (and waiting) units. */
  private async reopenStages(
    tx: Prisma.TransactionClient,
    jobId: string,
    failed: readonly HighlightContinueStageRun[],
  ): Promise<void> {
    if (failed.length === 0) return;
    const stages = failed.map((run) => run.stage);
    await tx.highlightStageRun.updateMany({
      where: { id: { in: failed.map((run) => run.id) } },
      data: { status: HighlightStageStatus.PENDING, errorCode: null, finishedAt: null },
    });
    await tx.highlightWorkUnit.updateMany({
      where: {
        jobId,
        stage: { in: stages },
        status: { in: [HighlightWorkUnitStatus.FAILED, HighlightWorkUnitStatus.PENDING] },
      },
      data: {
        status: HighlightWorkUnitStatus.PENDING,
        attempts: 0,
        nextAttemptAt: null,
        errorCode: null,
      },
    });
    for (const stage of stages) {
      const unitsDone = await tx.highlightWorkUnit.count({
        where: { jobId, stage, status: HighlightWorkUnitStatus.DONE },
      });
      await tx.highlightStageRun.updateMany({ where: { jobId, stage }, data: { unitsDone } });
    }
  }

  /** A failed job nobody holds, whose results are still there and which is not being deleted. */
  private continuable(userId: string, jobId: string): Prisma.HighlightJobWhereInput {
    return {
      id: jobId,
      userId,
      status: HighlightJobStatus.FAILED,
      leaseOwner: null,
      resultsWipedAt: null,
      deleteRequestedAt: null,
    };
  }
}
