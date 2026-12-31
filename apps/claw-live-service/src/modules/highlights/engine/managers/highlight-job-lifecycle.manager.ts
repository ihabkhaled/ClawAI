import { requireRow } from '@claw/shared-utilities';
import {
  HighlightErrorCode,
  HighlightJobStatus as WireJobStatus,
  HighlightPauseReason as WirePauseReason,
} from '@claw/shared-types';
import { Injectable, Logger } from '@nestjs/common';

import {
  type HighlightJob,
  HighlightJobStatus,
  type HighlightJobUpdateInput,
  HighlightPauseReason,
  HighlightStageStatus,
} from '../../../../generated/prisma';
import { HIGHLIGHT_MS_PER_HOUR } from '../../contracts/constants/highlight-policy.constants';
import type { HighlightJobLease } from '../../contracts/types/highlight-job.types';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import {
  highlightResultRetentionHours,
  highlightResultsExpireAt,
} from '../../contracts/utilities/highlight-result-retention.utility';
import { HIGHLIGHT_FALLBACK_SOURCE_RETENTION_HOURS } from '../constants/highlight-engine-runtime.constants';
import { HighlightJobStateRepository } from '../repositories/highlight-job-state.repository';
import { HighlightLeaseRepository } from '../repositories/highlight-lease.repository';
import { HighlightEngineNotifierService } from '../services/highlight-engine-notifier.service';
import { HighlightEnginePortsService } from '../services/highlight-engine-ports.service';
import { HighlightFencedWriterService } from '../services/highlight-fenced-writer.service';
import type { HighlightJobRetention } from '../types/highlight-engine.types';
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
        const row = await tx.orm.public.HighlightJob.where({ id: lease.jobId })
          .select('startedAt')
          .first();
        // A unit left running with no attempts left cannot be run again.
        await this.state.failExhaustedUnits(tx, lease.jobId, HighlightErrorCode.HIGHLIGHT_POISON);
        await this.state.resetRunningUnits(tx, lease.jobId);
        return tx.orm.public.HighlightJob.where({ id: lease.jobId })
          .updateFirst({
            status: HighlightJobStatus.RUNNING,
            startedAt: row?.startedAt ?? new Date(),
            resumeAt: null,
            pauseReason: null,
            sourceExpiresAt: null,
          })
          .then((updated) => requireRow(updated, 'HighlightJob'));
      },
    );
    this.publish(job);
    return job.startedAt ?? new Date();
  }

  async pause(lease: HighlightJobLease, reason: WirePauseReason): Promise<void> {
    const sourceHours = await this.sourceHours();
    const job = await this.writer.bookkeep(lease, [HighlightJobStatus.RUNNING], async (tx) => {
      await this.state.resetRunningUnits(tx, lease.jobId);
      return this.hand(tx, lease, {
        status: HighlightJobStatus.PAUSED_CREDITS,
        pauseReason: asEnum(HighlightPauseReason, reason),
        // An unresumed pause fails when the source expires.
        sourceExpiresAt: new Date(Date.now() + sourceHours * HIGHLIGHT_MS_PER_HOUR),
      });
    });
    this.publish(job);
  }

  /** FAILED with a stable code; also the end of a poison job that never started. */
  async fail(lease: HighlightJobLease, errorCode: HighlightErrorCode): Promise<void> {
    const retention = await this.retention(await this.leases.policyVersionOf(lease.jobId));
    const job = await this.writer.bookkeep(
      lease,
      [HighlightJobStatus.QUEUED, HighlightJobStatus.RUNNING],
      async (tx) => {
        await this.state.resetRunningUnits(tx, lease.jobId);
        await this.closeRunningStages(tx, lease.jobId, HighlightStageStatus.FAILED);
        const reasons = await this.state.failureReasons(tx, lease.jobId);
        return this.end(tx, lease, retention, {
          status: HighlightJobStatus.FAILED,
          failureCode: errorCode,
          // Additive (ADR-305): the named reasons beside the one headline code, which old clients still read.
          failureReasons: reasons.length === 0 ? null : reasons,
        });
      },
    );
    this.logger.warn(`job failed jobId=${lease.jobId} code=${errorCode}`);
    this.publish(job);
  }

  /** Every stage ran: COMPLETED, PARTIAL with fewer ready clips than asked, or FAILED with none. */
  async complete(lease: HighlightJobLease): Promise<void> {
    const retention = await this.retention(await this.leases.policyVersionOf(lease.jobId));
    const job = await this.writer.bookkeep(lease, [HighlightJobStatus.RUNNING], async (tx) => {
      const ready = await this.state.countReadyClips(tx, lease.jobId);
      if (ready === 0) {
        return this.end(tx, lease, retention, {
          status: HighlightJobStatus.FAILED,
          failureCode: HighlightErrorCode.HIGHLIGHT_NO_CLIPS,
        });
      }
      const row = await tx.orm.public.HighlightJob.where({ id: lease.jobId })
        .select('clipCount')
        .first();
      const status =
        ready < (row?.clipCount ?? 0)
          ? HighlightJobStatus.COMPLETED_PARTIAL
          : HighlightJobStatus.COMPLETED;
      return this.end(tx, lease, retention, { status, progressPercent: 100 });
    });
    this.publish(job);
  }

  async cancel(lease: HighlightJobLease): Promise<void> {
    const retention = await this.retention(await this.leases.policyVersionOf(lease.jobId));
    const job = await this.writer.bookkeep(lease, [HighlightJobStatus.CANCELLING], async (tx) => {
      await this.state.resetRunningUnits(tx, lease.jobId);
      await this.closeRunningStages(tx, lease.jobId, HighlightStageStatus.PENDING);
      return this.end(tx, lease, retention, { status: HighlightJobStatus.CANCELLED });
    });
    this.publish(job);
  }

  async failExpiredPauses(): Promise<void> {
    const now = new Date();
    for (const pause of await this.leases.findExpiredPauses(now)) {
      const hours = await this.resultHours(pause.policyVersion);
      const job = await this.leases.failExpiredPause(
        pause.id,
        now,
        highlightResultsExpireAt(now, hours),
      );
      if (job === null) continue;
      this.notifier.status(job.id, {
        status: WireJobStatus.FAILED,
        progressPercent: job.progressPercent,
        pauseReason: null,
        failureCode: HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED,
      });
    }
  }

  /** If a policy cannot be read, a job still has to end: the defaults apply. */
  private async retention(policyVersion: number | null): Promise<HighlightJobRetention> {
    return {
      sourceHours: await this.sourceHours(),
      resultHours: await this.resultHours(policyVersion),
    };
  }

  private async sourceHours(): Promise<number> {
    try {
      return (await this.ports.policy().active()).config.sourceRetentionHours;
    } catch (error: unknown) {
      this.logger.warn(`source retention default used: ${describeSafeError(error)}`);
      return HIGHLIGHT_FALLBACK_SOURCE_RETENTION_HOURS;
    }
  }

  /** The pinned version: the download time the user was shown before paying (ADR-249). */
  private async resultHours(policyVersion: number | null): Promise<number> {
    if (policyVersion === null) return highlightResultRetentionHours(null);
    try {
      const pinned = await this.ports.policy().byVersion(policyVersion);
      return highlightResultRetentionHours(pinned.config);
    } catch (error: unknown) {
      this.logger.warn(`result retention default used: ${describeSafeError(error)}`);
      return highlightResultRetentionHours(null);
    }
  }

  private end(
    tx: FencedTx,
    lease: HighlightJobLease,
    retention: HighlightJobRetention,
    data: HighlightJobUpdateInput,
  ): Promise<HighlightJob> {
    const now = new Date();
    const clipsExpireAt = highlightResultsExpireAt(now, retention.resultHours);
    const sourceUntil = now.getTime() + retention.sourceHours * HIGHLIGHT_MS_PER_HOUR;
    return this.hand(tx, lease, {
      ...data,
      clipsExpireAt,
      // The source copy never outlives the results.
      sourceExpiresAt: new Date(Math.min(sourceUntil, clipsExpireAt.getTime())),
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
    data: HighlightJobUpdateInput,
  ): Promise<HighlightJob> {
    return tx.orm.public.HighlightJob.where({ id: lease.jobId })
      .updateFirst((job, { fns }) => ({
        ...data,
        leaseOwner: null,
        leaseExpiresAt: null,
        resumeAt: null,
        staleClaims: 0,
        generation: fns.add(job.generation, 1),
      }))
      .then((row) => requireRow(row, 'HighlightJob'));
  }

  private async closeRunningStages(
    tx: FencedTx,
    jobId: string,
    status: HighlightStageStatus,
  ): Promise<void> {
    await tx.orm.public.HighlightStageRun.where({
      jobId,
      status: HighlightStageStatus.RUNNING,
    }).updateAndCount({ status });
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
