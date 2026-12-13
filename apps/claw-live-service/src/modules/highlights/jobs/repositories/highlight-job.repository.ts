import { Injectable } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import {
  HighlightJobStatus,
  HighlightYoutubeAccountStatus,
  type Prisma,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_USER_CAUSED_FAILURE_CODES } from '../../contracts/constants/highlight-monthly-quota.constants';
import { HIGHLIGHT_RETRYABLE_JOB_STATUSES } from '../../contracts/constants/highlight-retry.constants';
import {
  HIGHLIGHT_ACTIVE_JOB_STATUSES,
  HIGHLIGHT_ADMISSION_LOCK_PREFIX,
  HIGHLIGHT_CANCELLABLE_JOB_STATUSES,
  HIGHLIGHT_CLIP_ASSET_KINDS,
  HIGHLIGHT_JOB_DETAIL_INCLUDE,
  HIGHLIGHT_JOB_SUMMARY_INCLUDE,
  HIGHLIGHT_TERMINAL_JOB_STATUSES,
} from '../constants/highlight-job.constants';
import { HighlightAdmissionKind } from '../enums/highlight-admission-kind.enum';
import { highlightJobSearchWhere } from '../utilities/highlight-job-search.utility';
import type {
  HighlightAdmissionRequest,
  HighlightAdmissionResult,
  HighlightIdempotentJob,
  HighlightJobDetailRow,
  HighlightJobSummaryRow,
  HighlightListPosition,
  HighlightPlanUsage,
  HighlightResumeUpdate,
  HighlightUsageWindow,
} from '../types/highlight-job-records.types';
import type { HighlightJobListScope } from '../types/highlight-job-requests.types';

/**
 * Every query is scoped to the owner: a foreign id and a missing id look the same. A job being
 * deleted is invisible to its owner.
 */
@Injectable()
export class HighlightJobRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The refunds of these jobs (the caller already checked they are the user's own). */
  listRefunds(
    jobIds: readonly string[],
  ): Promise<Array<{ jobId: string; refundedMicroUsd: bigint | null }>> {
    return this.prisma.highlightJobRefund.findMany({
      where: { jobId: { in: [...jobIds] } },
      select: { jobId: true, refundedMicroUsd: true },
    });
  }

  findOwned(userId: string, jobId: string): Promise<HighlightJobDetailRow | null> {
    return this.prisma.highlightJob.findFirst({
      where: { id: jobId, userId, status: { not: HighlightJobStatus.DELETING } },
      include: HIGHLIGHT_JOB_DETAIL_INCLUDE,
    });
  }

  /** For delete only: the owner's job in any status. */
  findOwnedStatus(userId: string, jobId: string): Promise<{ status: HighlightJobStatus } | null> {
    return this.prisma.highlightJob.findFirst({
      where: { id: jobId, userId },
      select: { status: true },
    });
  }

  async hasOwnedTombstone(userId: string, jobId: string): Promise<boolean> {
    const count = await this.prisma.highlightTombstone.count({ where: { jobId, userId } });
    return count > 0;
  }

  /**
   * `scope` absent keeps today's behaviour (every non-DELETING job); `ACTIVE`/`PREVIOUS` swap it
   * for the owner-facing tabs. `older` and a `search` match both use `OR`, so they are combined
   * under one `AND` rather than spread into the same object (the second `OR` would win).
   */
  listOwned(
    userId: string,
    after: HighlightListPosition | null,
    take: number,
    scope?: HighlightJobListScope,
    search?: string,
  ): Promise<HighlightJobSummaryRow[]> {
    const older: Prisma.HighlightJobWhereInput =
      after === null
        ? {}
        : {
            OR: [
              { createdAt: { lt: after.createdAt } },
              { createdAt: after.createdAt, id: { lt: after.id } },
            ],
          };
    const conditions: Prisma.HighlightJobWhereInput[] = [
      { userId },
      this.scopeFilter(scope),
      older,
    ];
    if (search !== undefined) conditions.push(highlightJobSearchWhere(search));
    return this.prisma.highlightJob.findMany({
      where: { AND: conditions },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      include: HIGHLIGHT_JOB_SUMMARY_INCLUDE,
    });
  }

  private scopeFilter(scope: HighlightJobListScope | undefined): Prisma.HighlightJobWhereInput {
    if (scope === 'ACTIVE') return { status: { in: [...HIGHLIGHT_ACTIVE_JOB_STATUSES] } };
    if (scope === 'PREVIOUS') return { status: { in: [...HIGHLIGHT_TERMINAL_JOB_STATUSES] } };
    return { status: { not: HighlightJobStatus.DELETING } };
  }

  findByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<HighlightIdempotentJob | null> {
    return this.prisma.highlightJob.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey } },
      select: { id: true, requestHash: true },
    });
  }

  async ownedYoutubeAccountStatus(
    userId: string,
    accountId: string,
  ): Promise<HighlightYoutubeAccountStatus | null> {
    const account = await this.prisma.highlightYoutubeAccount.findFirst({
      where: { id: accountId, userId, status: { not: HighlightYoutubeAccountStatus.REVOKED } },
      select: { status: true },
    });
    return account?.status ?? null;
  }

  /** What the monthly limit has counted since `since`. */
  monthlyJobsSince(userId: string, since: Date): Promise<number> {
    return this.countMonthlyJobsSince(this.prisma, userId, since);
  }

  /**
   * Creates the job under a per-user advisory lock, so two concurrent requests can never both pass
   * a plan limit, and a repeated idempotency key finds the first job.
   */
  admit(request: HighlightAdmissionRequest): Promise<HighlightAdmissionResult> {
    const { userId, idempotencyKey } = request;
    return this.prisma.$transaction(async (tx): Promise<HighlightAdmissionResult> => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${HIGHLIGHT_ADMISSION_LOCK_PREFIX}${userId}`}, 0))`;
      const existing = await tx.highlightJob.findUnique({
        where: { userId_idempotencyKey: { userId, idempotencyKey } },
        select: { id: true, requestHash: true },
      });
      if (existing !== null) {
        return {
          kind: HighlightAdmissionKind.EXISTING,
          jobId: existing.id,
          requestHash: existing.requestHash,
        };
      }
      const errorCode = request.refuse(await this.usage(tx, userId, request.window));
      if (errorCode !== null) return { kind: HighlightAdmissionKind.REFUSED, errorCode };
      // One uploaded file feeds one job: a second request with the same token is a used token.
      const uploadId = request.data.sourceUploadId;
      if (typeof uploadId === 'string' && (await this.uploadIsTaken(tx, userId, uploadId))) {
        return {
          kind: HighlightAdmissionKind.REFUSED,
          errorCode: HighlightErrorCode.HIGHLIGHT_PROBE_TOKEN_INVALID,
        };
      }
      const job = await tx.highlightJob.create({
        data: { ...request.data, userId, idempotencyKey, models: { create: request.models } },
        select: { id: true },
      });
      if (request.attestation !== null) {
        await tx.highlightRightsAttestation.create({
          data: { ...request.attestation, userId, jobId: job.id, stage: 'CREATE' },
        });
      }
      return { kind: HighlightAdmissionKind.CREATED, jobId: job.id };
    });
  }

  /**
   * Taken means a running or successful job holds the file. An unsuccessful job of the same user
   * gives its kept file to the new one (ADR-270): its link is cleared inside the admission
   * transaction, with a conditional update, so only one new job can win it.
   */
  private async uploadIsTaken(
    tx: Prisma.TransactionClient,
    userId: string,
    uploadId: string,
  ): Promise<boolean> {
    const job = await tx.highlightJob.findUnique({
      where: { sourceUploadId: uploadId },
      select: { id: true },
    });
    if (job === null) return false;
    const given = await tx.highlightJob.updateMany({
      where: {
        sourceUploadId: uploadId,
        userId,
        status: { in: [...HIGHLIGHT_RETRYABLE_JOB_STATUSES] },
      },
      data: { sourceUploadId: null },
    });
    return given.count !== 1;
  }

  /** False when the job left the cancellable statuses in the meantime. */
  async requestCancel(userId: string, jobId: string, at: Date): Promise<boolean> {
    const result = await this.prisma.highlightJob.updateMany({
      where: { id: jobId, userId, status: { in: [...HIGHLIGHT_CANCELLABLE_JOB_STATUSES] } },
      data: {
        status: HighlightJobStatus.CANCELLING,
        cancelRequestedAt: at,
        resumeAt: null,
        pauseReason: null,
      },
    });
    return result.count === 1;
  }

  async resume(update: HighlightResumeUpdate): Promise<boolean> {
    const result = await this.prisma.highlightJob.updateMany({
      where: {
        id: update.jobId,
        userId: update.userId,
        status: HighlightJobStatus.PAUSED_CREDITS,
      },
      data: {
        status: update.hasStarted ? HighlightJobStatus.RUNNING : HighlightJobStatus.QUEUED,
        approvedMaxMicroUsd: update.approvedMaxMicroUsd,
        pauseReason: null,
        resumeAt: null,
        sourceExpiresAt: null,
        staleClaims: 0,
      },
    });
    return result.count === 1;
  }

  /** DELETING never sends a finished notification, so a pending marker is dropped with it. */
  async markDeleting(userId: string, jobId: string, at: Date): Promise<void> {
    await this.prisma.highlightJob.updateMany({
      where: { id: jobId, userId, status: { not: HighlightJobStatus.DELETING } },
      data: {
        status: HighlightJobStatus.DELETING,
        deleteRequestedAt: at,
        resumeAt: null,
        pauseReason: null,
        finishedEventPendingAt: null,
      },
    });
  }

  /** Every job, whatever became of it, and every continue of a failed job: the daily limit. */
  private async countJobsSince(
    client: Prisma.TransactionClient,
    userId: string,
    since: Date,
  ): Promise<number> {
    // A deleted job still counts: its tombstone keeps the day and month limits honest.
    const [live, deleted, continued] = [
      await client.highlightJob.count({ where: { userId, createdAt: { gte: since } } }),
      await client.highlightTombstone.count({ where: { userId, jobCreatedAt: { gte: since } } }),
      await client.highlightJobContinue.count({ where: { userId, createdAt: { gte: since } } }),
    ];
    return live + deleted + continued;
  }

  /**
   * The monthly limit: every job but one that failed because of our error (or for a cause nobody
   * classified). A job keeps its failure code while it is being deleted, and its tombstone keeps it
   * after, so deleting never changes what counts.
   */
  private async countMonthlyJobsSince(
    client: Prisma.TransactionClient,
    userId: string,
    since: Date,
  ): Promise<number> {
    const counted = {
      OR: [
        { failureCode: null },
        { failureCode: { in: [...HIGHLIGHT_USER_CAUSED_FAILURE_CODES] } },
      ],
    };
    const [live, deleted] = [
      await client.highlightJob.count({ where: { userId, createdAt: { gte: since }, ...counted } }),
      await client.highlightTombstone.count({
        where: { userId, jobCreatedAt: { gte: since }, ...counted },
      }),
    ];
    return live + deleted;
  }

  /** What the plan limits read. Call it under the user's admission lock. */
  async usage(
    tx: Prisma.TransactionClient,
    userId: string,
    window: HighlightUsageWindow,
  ): Promise<HighlightPlanUsage> {
    const activeJobs = await tx.highlightJob.count({
      where: { userId, status: { in: [...HIGHLIGHT_ACTIVE_JOB_STATUSES] } },
    });
    const stored = await tx.highlightAsset.aggregate({
      where: { job: { userId }, kind: { in: [...HIGHLIGHT_CLIP_ASSET_KINDS] }, deletedAt: null },
      _sum: { bytes: true },
    });
    return {
      activeJobs,
      jobsToday: await this.countJobsSince(tx, userId, window.dayStart),
      jobsThisMonth: await this.countMonthlyJobsSince(tx, userId, window.monthStart),
      storedBytes: stored._sum.bytes ?? 0n,
    };
  }
}
