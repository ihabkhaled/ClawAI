import { Logger } from '@nestjs/common';

import { HighlightJobStatus } from '../../../../generated/prisma';
import type { HighlightJobLease } from '../../contracts/types/highlight-job.types';
import { HighlightAbortReason } from '../enums/highlight-abort-reason.enum';
import type { HighlightLeaseRepository } from '../repositories/highlight-lease.repository';
import type { HighlightEngineTimings } from '../types/highlight-engine.types';
import { describeSafeError } from '../utilities/highlight-safe-error.utility';

/**
 * Holds one claimed job's lease and the signal everything working on it listens to. Not
 * injectable: one per claim.
 *
 * - A heartbeat renews the lease every 10 s on its own timer, whether or not anything commits.
 * - A deadline timer aborts the signal one heartbeat before the lease would expire when no renewal
 *   succeeded, even while a renewal hangs, so child processes die before another worker may claim
 *   the job.
 * - The heartbeat also notices a cancel or delete request. It keeps beating after an abort, so
 *   the cancel or delete that follows still holds the lease.
 */
export class HighlightLeaseKeeper {
  private readonly logger = new Logger(HighlightLeaseKeeper.name);
  private readonly controller = new AbortController();
  private heartbeat: NodeJS.Timeout | undefined;
  private deadline: NodeJS.Timeout | undefined;
  private beating = false;
  private stopped = false;

  constructor(
    private readonly leases: HighlightLeaseRepository,
    readonly lease: HighlightJobLease,
    private readonly timings: HighlightEngineTimings,
    private readonly claimedStatus: HighlightJobStatus,
  ) {}

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  /** Why the signal aborted first, or null while it has not. */
  get reason(): HighlightAbortReason | null {
    return this.controller.signal.aborted
      ? (this.controller.signal.reason as HighlightAbortReason)
      : null;
  }

  start(): void {
    if (this.heartbeat !== undefined || this.stopped) return;
    this.armDeadline(Date.now());
    this.heartbeat = setInterval(() => void this.beat(), this.timings.heartbeatMs);
    this.heartbeat.unref();
  }

  /** Only the first reason counts. */
  abort(reason: HighlightAbortReason): void {
    if (!this.controller.signal.aborted) this.controller.abort(reason);
  }

  stop(): void {
    this.stopped = true;
    clearInterval(this.heartbeat);
    clearTimeout(this.deadline);
  }

  async beat(): Promise<void> {
    if (this.beating || this.stopped) return;
    this.beating = true;
    const sentAt = Date.now();
    try {
      const status = await this.leases.renew(this.lease, this.timings.leaseMs);
      if (this.stopped) return;
      if (status === null) {
        this.abort(HighlightAbortReason.LEASE_LOST);
        return;
      }
      this.armDeadline(sentAt);
      this.notice(status);
    } catch (error: unknown) {
      // The deadline decides when too many failures lose the lease.
      this.logger.warn(
        `heartbeat failed jobId=${this.lease.jobId} error=${describeSafeError(error)}`,
      );
    } finally {
      this.beating = false;
    }
  }

  private notice(status: HighlightJobStatus): void {
    if (status === this.claimedStatus) return;
    if (status === HighlightJobStatus.CANCELLING) this.abort(HighlightAbortReason.CANCEL);
    if (status === HighlightJobStatus.DELETING) this.abort(HighlightAbortReason.DELETE);
  }

  /** `renewedAt` is when the successful renewal was sent: the lease lasts at least from then. */
  private armDeadline(renewedAt: number): void {
    clearTimeout(this.deadline);
    const safeMs = this.timings.leaseMs - this.timings.heartbeatMs;
    this.deadline = setTimeout(
      () => this.abort(HighlightAbortReason.LEASE_LOST),
      Math.max(0, renewedAt + safeMs - Date.now()),
    );
    this.deadline.unref();
  }
}
