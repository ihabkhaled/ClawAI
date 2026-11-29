import {
  HighlightErrorCode,
  HighlightJobStatus as WireJobStatus,
  HighlightPauseReason as WirePauseReason,
} from '@claw/shared-types';
import { Injectable, Logger } from '@nestjs/common';

import {
  HighlightJobStatus,
  HighlightPauseReason,
  HighlightStageStatus,
  type Prisma,
} from '../../../../generated/prisma';
import { HIGHLIGHT_MAX_UNIT_ATTEMPTS } from '../../contracts/constants/highlight-engine.constants';
import type { HighlightJobLease } from '../../contracts/types/highlight-job.types';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import {
  HIGHLIGHT_FALLBACK_CLIP_RETENTION_DAYS,
  HIGHLIGHT_FALLBACK_SOURCE_RETENTION_HOURS,
} from '../constants/highlight-engine-runtime.constants';
import { HighlightJobStateRepository } from '../repositories/highlight-job-state.repository';
import { HighlightLeaseRepository } from '../repositories/highlight-lease.repository';
import { HighlightEngineNotifierService } from '../services/highlight-engine-notifier.service';
import { HighlightEnginePortsService } from '../services/highlight-engine-ports.service';
import { HighlightFencedWriterService } from '../services/highlight-fenced-writer.service';
import type { HighlightJobExpiry } from '../types/highlight-engine.types';
import { describeSafeError } from '../utilities/highlight-safe-error.utility';
import { asEnum } from '../utilities/highlight-stored-enum.utility';

/**
 * The job's status changes (architecture 2.3). Each is a fenced write that matches only the
 * status it starts from, so a pause or a completion can never overwrite a cancel or a delete that
 * arrived meanwhile: it throws HighlightLeaseLostError, the runner hands the job back and the next
 * claim handles the new status. Every end moves the generation on.
 */
@Injectable()
export class HighlightJobLifecycleManager {
  private readonly logger = new Logger(HighlightJobLifecycleManager.name);

  constructor(
    private readonly writer: HighlightFencedWriterService,
    private readonly state: HighlightJobStateRepository,
    private readonly leases: HighlightLeaseRepository,
    private readonly ports: HighlightEnginePortsService,
    private readonly notifier: HighlightEngineNotifierService,
  ) {}

  /** QUEUED or RUNNING becomes RUNNING. Returns when the job first started. */
  async activate(lease: HighlightJobLease): Promise<Date> {
    const job = await this.writer.bookkeep(
      lease,
      [HighlightJobStatus.QUEUED, HighlightJobStatus.RUNNING],
      async (tx) => {
        const row = await tx.highlightJob.findUnique({
          where: { id: lease.jobId },
          select: { startedAt: true },
        });
        // A unit left running with no attempts left cannot be run again.
        await this.state.failExhaustedUnits(
          tx,
          lease.jobId,
          HIGHLIGHT_MAX_UNIT_ATTEMPTS,
          HighlightErrorCode.HIGHLIGHT_POISON,
        );
        await this.state.resetRunningUnits(tx, lease.jobId);
        return tx.highlightJob.update({
          where: { id: lease.jobId },
          data: {
            status: HighlightJobStatus.RUNNING,
            startedAt: row?.startedAt ?? new Date(),
            resumeAt: null,
            pauseReason: null,
            sourceExpiresAt: null,
          },
        });
      },
    );
    this.publish(job);
    return job.startedAt ?? new Date();
  }

  async pause(lease: HighlightJobLease, reason: WirePauseReason): Promise<void> {
    const expiry = await this.expiry();
    const job = await this.writer.bookkeep(lease, [HighlightJobStatus.RUNNING], async (tx) => {
      await this.state.resetRunningUnits(tx, lease.jobId);
      return this.hand(tx, lease, {
        status: HighlightJobStatus.PAUSED_CREDITS,
        pauseReason: asEnum(HighlightPauseReason, reason),
        // An unresumed pause fails when the source expires.
        sourceExpiresAt: expiry.sourceExpiresAt,
      });
    });
    this.publish(job);
  }

  /** FAILED with a stable code; also the end of a poison job that never started. */
  async fail(lease: HighlightJobLease, errorCode: HighlightErrorCode): Promise<void> {
    const expiry = await this.expiry();
    const job = await this.writer.bookkeep(
      lease,
      [HighlightJobStatus.QUEUED, HighlightJobStatus.RUNNING],
      async (tx) => {
        await this.state.resetRunningUnits(tx, lease.jobId);
        await this.closeRunningStages(tx, lease.jobId, HighlightStageStatus.FAILED);
        return this.end(tx, lease, expiry, {
          status: HighlightJobStatus.FAILED,
          failureCode: errorCode,
        });
      },
    );
    this.logger.warn(`job failed jobId=${lease.jobId} code=${errorCode}`);
    this.publish(job);
  }

  /** Every stage ran: COMPLETED, PARTIAL with fewer ready clips than asked, or FAILED with none. */
  async complete(lease: HighlightJobLease): Promise<void> {
    const expiry = await this.expiry();
    const job = await this.writer.bookkeep(lease, [HighlightJobStatus.RUNNING], async (tx) => {
      const ready = await this.state.countReadyClips(tx, lease.jobId);
      if (ready === 0) {
        return this.end(tx, lease, expiry, {
          status: HighlightJobStatus.FAILED,
          failureCode: HighlightErrorCode.HIGHLIGHT_NO_CLIPS,
        });
      }
      const row = await tx.highlightJob.findUnique({
        where: { id: lease.jobId },
        select: { clipCount: true },
      });
      const status =
        ready < (row?.clipCount ?? 0)
          ? HighlightJobStatus.COMPLETED_PARTIAL
          : HighlightJobStatus.COMPLETED;
      return this.end(tx, lease, expiry, { status, progressPercent: 100 });
    });
    this.publish(job);
  }

  async cancel(lease: HighlightJobLease): Promise<void> {
    const expiry = await this.expiry();
    const job = await this.writer.bookkeep(lease, [HighlightJobStatus.CANCELLING], async (tx) => {
      await this.state.resetRunningUnits(tx, lease.jobId);
      await this.closeRunningStages(tx, lease.jobId, HighlightStageStatus.PENDING);
      return this.end(tx, lease, expiry, { status: HighlightJobStatus.CANCELLED });
    });
    this.publish(job);
  }

  async failExpiredPauses(): Promise<void> {
    const expiry = await this.expiry();
    const failed = await this.leases.failExpiredPauses(new Date(), expiry);
    for (const job of failed) {
      this.notifier.status(job.id, {
        status: WireJobStatus.FAILED,
        progressPercent: job.progressPercent,
        pauseReason: null,
        failureCode: HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED,
      });
    }
  }

  /** Retention follows the ACTIVE policy; if it cannot be read, a job still has to end. */
  private async expiry(): Promise<HighlightJobExpiry> {
    let sourceHours = HIGHLIGHT_FALLBACK_SOURCE_RETENTION_HOURS;
    let clipDays = HIGHLIGHT_FALLBACK_CLIP_RETENTION_DAYS;
    try {
      const { config } = await this.ports.policy().active();
      sourceHours = config.sourceRetentionHours;
      clipDays = config.clipRetentionDays;
    } catch (error: unknown) {
      this.logger.warn(`retention defaults used: ${describeSafeError(error)}`);
    }
    const now = Date.now();
    return {
      sourceExpiresAt: new Date(now + sourceHours * 3_600_000),
      clipsExpireAt: new Date(now + clipDays * 86_400_000),
    };
  }

  private end(
    tx: FencedTx,
    lease: HighlightJobLease,
    expiry: HighlightJobExpiry,
    data: Prisma.HighlightJobUpdateInput,
  ): ReturnType<FencedTx['highlightJob']['update']> {
    const now = new Date();
    return this.hand(tx, lease, {
      ...data,
      ...expiry,
      currentStage: null,
      pauseReason: null,
      finishedAt: now,
      // The jobs module sends the finished event and notification, then clears this.
      finishedEventPendingAt: now,
    });
  }

  /** Writes the change and lets go of the lease. */
  private hand(
    tx: FencedTx,
    lease: HighlightJobLease,
    data: Prisma.HighlightJobUpdateInput,
  ): ReturnType<FencedTx['highlightJob']['update']> {
    return tx.highlightJob.update({
      where: { id: lease.jobId },
      data: {
        ...data,
        leaseOwner: null,
        leaseExpiresAt: null,
        resumeAt: null,
        staleClaims: 0,
        generation: { increment: 1 },
      },
    });
  }

  private async closeRunningStages(
    tx: FencedTx,
    jobId: string,
    status: HighlightStageStatus,
  ): Promise<void> {
    await tx.highlightStageRun.updateMany({
      where: { jobId, status: HighlightStageStatus.RUNNING },
      data: { status },
    });
  }

  private publish(job: {
    id: string;
    status: string;
    progressPercent: number;
    pauseReason: string | null;
    failureCode: string | null;
  }): void {
    this.notifier.status(job.id, {
      status: asEnum(WireJobStatus, job.status),
      progressPercent: job.progressPercent,
      pauseReason: toEnumMember(WirePauseReason, job.pauseReason ?? ''),
      failureCode: toEnumMember(HighlightErrorCode, job.failureCode ?? ''),
    });
  }
}
