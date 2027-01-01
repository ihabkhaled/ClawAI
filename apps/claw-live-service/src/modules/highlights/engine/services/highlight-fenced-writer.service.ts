import { Inject, Injectable } from '@nestjs/common';

import { type HighlightJobStatus } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import type { HighlightFencedWriterPort } from '../../contracts/ports/highlight-fenced-writer.port';
import type { HighlightJobLease } from '../../contracts/types/highlight-job.types';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_ENGINE_TIMINGS,
  HIGHLIGHT_TRANSACTION_TIMEOUT_MS,
  HIGHLIGHT_WRITABLE_STATUSES,
} from '../constants/highlight-engine-runtime.constants';
import type { HighlightEngineTimings } from '../types/highlight-engine.types';

/**
 * Every worker write (architecture 2.4). The transaction first renews the lease with a
 * conditional update on (job, generation, owner, status) and checks the tombstone. The update
 * locks the job row, so writes of parallel units are serialized. No match or a tombstone throws
 * HighlightLeaseLostError and nothing is written, so a stale holder can never write.
 */
@Injectable()
export class HighlightFencedWriterService implements HighlightFencedWriterPort {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(HIGHLIGHT_ENGINE_TIMINGS) private readonly timings: HighlightEngineTimings,
  ) {}

  /** A write that records progress: it also resets the poison counter. */
  commit<TResult>(
    lease: HighlightJobLease,
    write: (tx: FencedTx) => Promise<TResult>,
  ): Promise<TResult> {
    return this.fenced(lease, HIGHLIGHT_WRITABLE_STATUSES, { staleClaims: 0 }, write);
  }

  /**
   * An engine write that is not progress (starting the job, planning, starting a unit) or that
   * must happen only in `statuses` (a pause must never overwrite a cancel). It leaves the poison
   * counter alone, so a job that crashes the worker right after it is still counted.
   */
  bookkeep<TResult>(
    lease: HighlightJobLease,
    statuses: readonly HighlightJobStatus[],
    write: (tx: FencedTx) => Promise<TResult>,
  ): Promise<TResult> {
    return this.fenced(lease, statuses, {}, write);
  }

  private fenced<TResult>(
    lease: HighlightJobLease,
    statuses: readonly HighlightJobStatus[],
    extra: { staleClaims?: number },
    write: (tx: FencedTx) => Promise<TResult>,
  ): Promise<TResult> {
    return this.prisma.transaction(
      async (tx) => {
        const renewed = await tx.orm.public.HighlightJob.where({
          id: lease.jobId,
          generation: lease.generation,
          leaseOwner: lease.owner,
        })
          .where((job) => job.status.in([...statuses]))
          .updateAndCount({
            ...extra,
            leaseExpiresAt: new Date(Date.now() + this.timings.leaseMs),
          });
        if (renewed === 0) throw new HighlightLeaseLostError();
        const tombstone = await tx.orm.public.HighlightTombstone.where({
          jobId: lease.jobId,
        }).first();
        if (tombstone) throw new HighlightLeaseLostError();
        return write(tx);
      },
      { timeout: HIGHLIGHT_TRANSACTION_TIMEOUT_MS },
    );
  }
}
