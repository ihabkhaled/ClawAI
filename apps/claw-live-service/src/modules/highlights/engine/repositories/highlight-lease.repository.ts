import { HighlightErrorCode } from '@claw/shared-types';
import { param } from '@prisma/orm-postgres/runtime';
import { Injectable } from '@nestjs/common';

import { HighlightJobStatus, HighlightWorkUnitStatus } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { HighlightJobLease } from '../../contracts/types/highlight-job.types';
import {
  HIGHLIGHT_LEASED_STATUSES,
  HIGHLIGHT_TRANSACTION_TIMEOUT_MS,
} from '../constants/highlight-engine-runtime.constants';
import type { HighlightClaim, HighlightLeaseRelease } from '../types/highlight-engine.types';
import { asEnum } from '../utilities/highlight-stored-enum.utility';

/**
 * The lease columns of `highlight_jobs`: claim, heartbeat, hand-back and the sweep of expired
 * pauses. Stage writes go through the fenced writer. Lease times are UTC, like every Prisma
 * DateTime, so the claim compares them with `timezone('utc', now())` in any session time zone.
 */
@Injectable()
export class HighlightLeaseRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Atomically claims the oldest job in `statuses` whose lease is free (and, unless
   * `ignoreResumeAt`, whose resume time is due): bumps the generation (the fencing token), counts a
   * stale claim and takes the lease. SKIP LOCKED lets replicas claim without blocking each other.
   */
  async claimNext(request: {
    owner: string;
    statuses: readonly HighlightJobStatus[];
    ignoreResumeAt: boolean;
    leaseMs: number;
  }): Promise<HighlightClaim | null> {
    const { owner, ignoreResumeAt } = request;
    const statuses = [...request.statuses];
    const leaseSeconds = request.leaseMs / 1000;
    const statement = this.prisma.raw.sql`
      UPDATE highlight_jobs
         SET generation = generation + 1,
             stale_claims = stale_claims + 1,
             lease_owner = ${owner},
             lease_expires_at = timezone('utc', now()) + make_interval(secs => ${leaseSeconds}),
             updated_at = timezone('utc', now())
       WHERE id = (
         SELECT id FROM highlight_jobs
          WHERE status::text = ANY(${param(statuses, { codecId: 'pg/text@1' })}::text[])
            AND (lease_expires_at IS NULL OR lease_expires_at < timezone('utc', now()))
            AND (${ignoreResumeAt}::boolean OR resume_at IS NULL
                 OR resume_at <= timezone('utc', now()))
          ORDER BY queued_at, id
          FOR UPDATE SKIP LOCKED
          LIMIT 1)
      RETURNING id, generation, status::text AS status, stale_claims AS "staleClaims"`;
    const rows = await this.prisma.query(
      statement
        .returnsRow({
          id: 'pg/text@1',
          generation: 'pg/int4@1',
          status: 'pg/text@1',
          staleClaims: 'pg/int4@1',
        })
        .build(),
    );
    const [row] = rows;
    return row === undefined ? null : { ...row, status: asEnum(HighlightJobStatus, row.status) };
  }

  /**
   * The heartbeat: extends the lease and returns the job's status, or null when the lease is lost
   * (another generation, or a state nobody holds a lease in). It does not count as progress.
   */
  async renew(lease: HighlightJobLease, leaseMs: number): Promise<HighlightJobStatus | null> {
    const rows = await this.prisma.orm.public.HighlightJob.where(this.held(lease))
      .where((job) => job.status.in([...HIGHLIGHT_LEASED_STATUSES]))
      .select('status')
      .updateAll({ leaseExpiresAt: new Date(Date.now() + leaseMs) });
    return rows[0]?.status ?? null;
  }

  /**
   * Gives a claim back. The generation moves on, so a handler that is still running can write
   * nothing more even before somebody else claims the job. False when the lease was already lost.
   */
  release(lease: HighlightJobLease, release: HighlightLeaseRelease): Promise<boolean> {
    const { clean, resumeAt } = release;
    return this.prisma.transaction(
      async (tx) => {
        const freed = await tx.orm.public.HighlightJob.where(this.held(lease)).updateAndCount(
          (job, { fns }) => ({
            leaseOwner: null,
            leaseExpiresAt: null,
            generation: fns.add(job.generation, 1),
            ...(resumeAt === undefined ? {} : { resumeAt }),
          }),
        );
        if (freed === 0) return false;
        await tx.orm.public.HighlightWorkUnit.where({
          jobId: lease.jobId,
          status: HighlightWorkUnitStatus.RUNNING,
        }).updateAndCount((unit, { fns }) => ({
          status: HighlightWorkUnitStatus.PENDING,
          ...(clean ? { attempts: fns.subtract(unit.attempts, 1) } : {}),
        }));
        if (clean) {
          await tx.orm.public.HighlightJob.where({ id: lease.jobId })
            .where((job) => job.staleClaims.gt(0))
            .updateAndCount((job, { fns }) => ({
              staleClaims: fns.subtract(job.staleClaims, 1),
            }));
        }
        return true;
        // The same patience as a fenced write: a hand-back that gives up on a slow database leaves
        // the job unclaimable until its lease expires.
      },
      { timeout: HIGHLIGHT_TRANSACTION_TIMEOUT_MS },
    );
  }

  /** A cancel or delete that failed: nobody claims it again before `until`. */
  async deferCleanup(lease: HighlightJobLease, until: Date): Promise<void> {
    await this.prisma.orm.public.HighlightJob.where(this.held(lease)).updateAndCount(
      (job, { fns }) => ({
        leaseOwner: null,
        leaseExpiresAt: until,
        generation: fns.add(job.generation, 1),
      }),
    );
  }

  /** Every lease this process still holds (the last step of a shutdown). */
  async heldBy(owner: string): Promise<HighlightJobLease[]> {
    const rows = await this.prisma.orm.public.HighlightJob.where({ leaseOwner: owner })
      .select('id', 'generation')
      .all();
    return rows.map((row) => ({ jobId: row.id, generation: row.generation, owner }));
  }

  /** The policy version a job is pinned to, or null when the job is gone. */
  async policyVersionOf(jobId: string): Promise<number | null> {
    const row = await this.prisma.orm.public.HighlightJob.where({ id: jobId })
      .select('policyVersion')
      .first();
    return row?.policyVersion ?? null;
  }

  /** Pauses nobody resumed whose source expired. */
  async findExpiredPauses(now: Date): Promise<{ id: string; policyVersion: number }[]> {
    return this.prisma.orm.public.HighlightJob.where({ status: HighlightJobStatus.PAUSED_CREDITS })
      .where((job) => job.sourceExpiresAt.lt(now))
      .select('id', 'policyVersion')
      .all();
  }

  /** Fails one such pause. Null when it was resumed, cancelled or failed in the meantime. */
  async failExpiredPause(
    jobId: string,
    now: Date,
    clipsExpireAt: Date,
  ): Promise<{ id: string; progressPercent: number } | null> {
    const rows = await this.prisma.orm.public.HighlightJob.where({
      id: jobId,
      status: HighlightJobStatus.PAUSED_CREDITS,
    })
      .where((job) => job.sourceExpiresAt.lt(now))
      .select('id', 'progressPercent')
      .updateAll((job, { fns }) => ({
        status: HighlightJobStatus.FAILED,
        failureCode: HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED,
        pauseReason: null,
        currentStage: null,
        finishedAt: now,
        finishedEventPendingAt: now,
        clipsExpireAt,
        generation: fns.add(job.generation, 1),
      }));
    return rows[0] ?? null;
  }

  private held(lease: HighlightJobLease): { id: string; generation: number; leaseOwner: string } {
    return { id: lease.jobId, generation: lease.generation, leaseOwner: lease.owner };
  }
}
