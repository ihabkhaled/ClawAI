import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import {
  HighlightClipStatus,
  HighlightJobStatus,
  HighlightYoutubeAccountStatus,
} from '../../../../generated/prisma';
import { type PrismaSession } from '../../../../generated/prisma/client';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_USER_CAUSED_FAILURE_CODES } from '../../contracts/constants/highlight-monthly-quota.constants';
import { HIGHLIGHT_RETRYABLE_JOB_STATUSES } from '../../contracts/constants/highlight-retry.constants';
import {
  HIGHLIGHT_ACTIVE_JOB_STATUSES,
  HIGHLIGHT_ADMISSION_LOCK_PREFIX,
  HIGHLIGHT_CANCELLABLE_JOB_STATUSES,
  HIGHLIGHT_CLIP_ASSET_KINDS,
  HIGHLIGHT_RESEARCH_NOTE_LIMIT,
  HIGHLIGHT_TERMINAL_JOB_STATUSES,
} from '../constants/highlight-job.constants';
import { HighlightAdmissionKind } from '../enums/highlight-admission-kind.enum';
import { highlightJobSearchCondition } from '../utilities/highlight-job-search.utility';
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
  async listRefunds(
    jobIds: readonly string[],
  ): Promise<Array<{ jobId: string; refundedMicroUsd: bigint | null }>> {
    return this.prisma.orm.public.HighlightJobRefund.where((refund) => refund.jobId.in([...jobIds]))
      .select('jobId', 'refundedMicroUsd')
      .all();
  }

  async findOwned(userId: string, jobId: string): Promise<HighlightJobDetailRow | null> {
    const row = await this.prisma.orm.public.HighlightJob.where({ id: jobId, userId })
      .where((job) => job.status.neq(HighlightJobStatus.DELETING))
      .include('clips', (clips) =>
        clips.where((clip) => clip.status.eq(HighlightClipStatus.READY)).count(),
      )
      .include('models', (models) => models.orderBy((model) => model.position.asc()))
      // ADR-255: a pick that was replaced is shown as the model that really answered.
      .include('pickReplacements', (replacements) =>
        replacements.orderBy([
          (replacement) => replacement.position.asc(),
          (replacement) => replacement.sequence.asc(),
        ]),
      )
      .include('stageRuns')
      .include('researchNotes', (notes) =>
        notes.orderBy((note) => note.createdAt.asc()).limit(HIGHLIGHT_RESEARCH_NOTE_LIMIT),
      )
      .first();
    if (row === null) return null;
    const { clips, ...job } = row;
    return { ...job, _count: { clips } };
  }

  /** For delete only: the owner's job in any status. */
  findOwnedStatus(userId: string, jobId: string): Promise<{ status: HighlightJobStatus } | null> {
    return this.prisma.orm.public.HighlightJob.where({ id: jobId, userId })
      .select('status')
      .first();
  }

  async hasOwnedTombstone(userId: string, jobId: string): Promise<boolean> {
    const count = (
      await this.prisma.orm.public.HighlightTombstone.where({ jobId, userId }).aggregate((agg) => ({
        total: agg.count(),
      }))
    ).total;
    return count > 0;
  }

  /**
   * `scope` absent keeps today's behaviour (every non-DELETING job); `ACTIVE`/`PREVIOUS` swap it
   * for the owner-facing tabs. `after` is the last row of the previous page.
   */
  async listOwned(
    userId: string,
    after: HighlightListPosition | null,
    take: number,
    scope?: HighlightJobListScope,
    search?: string,
  ): Promise<HighlightJobSummaryRow[]> {
    const statuses = this.scopeStatuses(scope);
    const matches = search === undefined ? null : highlightJobSearchCondition(search);
    const rows = await this.prisma.orm.public.HighlightJob.where((job) =>
      and(
        job.userId.eq(userId),
        statuses === null ? job.status.neq(HighlightJobStatus.DELETING) : job.status.in(statuses),
        ...(after === null
          ? []
          : [
              or(
                job.createdAt.lt(after.createdAt),
                and(job.createdAt.eq(after.createdAt), job.id.lt(after.id)),
              ),
            ]),
        ...(matches === null ? [] : [matches(job)]),
      ),
    )
      .include('clips', (clips) =>
        clips.where((clip) => clip.status.eq(HighlightClipStatus.READY)).count(),
      )
      .orderBy([(job) => job.createdAt.desc(), (job) => job.id.desc()])
      .limit(take)
      .all();
    return rows.map(({ clips, ...job }) => ({ ...job, _count: { clips } }));
  }

  /** The statuses a named scope lists; null lists everything not being deleted. */
  private scopeStatuses(scope?: HighlightJobListScope): HighlightJobStatus[] | null {
    if (scope === 'ACTIVE') return [...HIGHLIGHT_ACTIVE_JOB_STATUSES];
    return scope === 'PREVIOUS' ? [...HIGHLIGHT_TERMINAL_JOB_STATUSES] : null;
  }

  findByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<HighlightIdempotentJob | null> {
    return this.prisma.orm.public.HighlightJob.where({ userId, idempotencyKey })
      .select('id', 'requestHash')
      .first();
  }

  async ownedYoutubeAccountStatus(
    userId: string,
    accountId: string,
  ): Promise<HighlightYoutubeAccountStatus | null> {
    const found = await this.prisma.orm.public.HighlightYoutubeAccount.where({
      id: accountId,
      userId,
    })
      .where((account) => account.status.neq(HighlightYoutubeAccountStatus.REVOKED))
      .select('status')
      .first();
    return found?.status ?? null;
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
    return this.prisma.transaction(async (tx): Promise<HighlightAdmissionResult> => {
      await tx.execute(
        tx.raw
          .sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${HIGHLIGHT_ADMISSION_LOCK_PREFIX}${userId}`}, 0))`
          .affectedCount()
          .build(),
      );
      const existing = await tx.orm.public.HighlightJob.where({ userId, idempotencyKey })
        .select('id', 'requestHash')
        .first();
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
      const job = await tx.orm.public.HighlightJob.select('id').create({
        ...request.data,
        userId,
        idempotencyKey,
        // Prisma refuses a nested create of no rows.
        ...(request.models.length === 0
          ? {}
          : { models: (models) => models.create(request.models) }),
      });
      if (request.attestation !== null) {
        await tx.orm.public.HighlightRightsAttestation.create({
          ...request.attestation,
          userId,
          jobId: job.id,
          stage: 'CREATE',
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
    tx: PrismaSession,
    userId: string,
    uploadId: string,
  ): Promise<boolean> {
    const job = await tx.orm.public.HighlightJob.where({ sourceUploadId: uploadId })
      .select('id')
      .first();
    if (job === null) return false;
    const given = await tx.orm.public.HighlightJob.where({ sourceUploadId: uploadId, userId })
      .where((row) => row.status.in([...HIGHLIGHT_RETRYABLE_JOB_STATUSES]))
      .updateAndCount({ sourceUploadId: null });
    return given !== 1;
  }

  /** False when the job left the cancellable statuses in the meantime. */
  async requestCancel(userId: string, jobId: string, at: Date): Promise<boolean> {
    const result = await this.prisma.orm.public.HighlightJob.where({ id: jobId, userId })
      .where((job) => job.status.in([...HIGHLIGHT_CANCELLABLE_JOB_STATUSES]))
      .updateAndCount({
        status: HighlightJobStatus.CANCELLING,
        cancelRequestedAt: at,
        resumeAt: null,
        pauseReason: null,
      });
    return result === 1;
  }

  async resume(update: HighlightResumeUpdate): Promise<boolean> {
    const result = await this.prisma.orm.public.HighlightJob.where({
      id: update.jobId,
      userId: update.userId,
      status: HighlightJobStatus.PAUSED_CREDITS,
    }).updateAndCount({
      status: update.hasStarted ? HighlightJobStatus.RUNNING : HighlightJobStatus.QUEUED,
      approvedMaxMicroUsd: update.approvedMaxMicroUsd,
      pauseReason: null,
      resumeAt: null,
      sourceExpiresAt: null,
      staleClaims: 0,
    });
    return result === 1;
  }

  /** DELETING never sends a finished notification, so a pending marker is dropped with it. */
  async markDeleting(userId: string, jobId: string, at: Date): Promise<void> {
    await this.prisma.orm.public.HighlightJob.where({ id: jobId, userId })
      .where((job) => job.status.neq(HighlightJobStatus.DELETING))
      .updateAndCount({
        status: HighlightJobStatus.DELETING,
        deleteRequestedAt: at,
        resumeAt: null,
        pauseReason: null,
        finishedEventPendingAt: null,
      });
  }

  /** Every job, whatever became of it, and every continue of a failed job: the daily limit. */
  private async countJobsSince(
    client: PrismaSession,
    userId: string,
    since: Date,
  ): Promise<number> {
    // A deleted job still counts: its tombstone keeps the day and month limits honest.
    const [live, deleted, continued] = [
      (
        await client.orm.public.HighlightJob.where({ userId })
          .where((job) => job.createdAt.gte(since))
          .aggregate((agg) => ({ total: agg.count() }))
      ).total,
      (
        await client.orm.public.HighlightTombstone.where({ userId })
          .where((tombstone) => tombstone.jobCreatedAt.gte(since))
          .aggregate((agg) => ({ total: agg.count() }))
      ).total,
      (
        await client.orm.public.HighlightJobContinue.where({ userId })
          .where((row) => row.createdAt.gte(since))
          .aggregate((agg) => ({ total: agg.count() }))
      ).total,
    ];
    return live + deleted + continued;
  }

  /**
   * The monthly limit: every job but one that failed because of our error (or for a cause nobody
   * classified). A job keeps its failure code while it is being deleted, and its tombstone keeps it
   * after, so deleting never changes what counts.
   */
  private async countMonthlyJobsSince(
    client: PrismaSession,
    userId: string,
    since: Date,
  ): Promise<number> {
    const userCaused = [...HIGHLIGHT_USER_CAUSED_FAILURE_CODES];
    const [live, deleted] = [
      (
        await client.orm.public.HighlightJob.where({ userId })
          .where((job) =>
            and(
              job.createdAt.gte(since),
              or(job.failureCode.isNull(), job.failureCode.in(userCaused)),
            ),
          )
          .aggregate((agg) => ({ total: agg.count() }))
      ).total,
      (
        await client.orm.public.HighlightTombstone.where({ userId })
          .where((tombstone) =>
            and(
              tombstone.jobCreatedAt.gte(since),
              or(tombstone.failureCode.isNull(), tombstone.failureCode.in(userCaused)),
            ),
          )
          .aggregate((agg) => ({ total: agg.count() }))
      ).total,
    ];
    return live + deleted;
  }

  /** What the plan limits read. Call it under the user's admission lock. */
  async usage(
    tx: PrismaSession,
    userId: string,
    window: HighlightUsageWindow,
  ): Promise<HighlightPlanUsage> {
    const activeJobs = (
      await tx.orm.public.HighlightJob.where({ userId })
        .where((job) => job.status.in([...HIGHLIGHT_ACTIVE_JOB_STATUSES]))
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    const stored = await tx.orm.public.HighlightAsset.where({ deletedAt: null })
      .where((asset) =>
        and(asset.job.some({ userId }), asset.kind.in([...HIGHLIGHT_CLIP_ASSET_KINDS])),
      )
      .aggregate((agg) => ({ sumBytes: agg.sumBigInt('bytes') }));
    return {
      activeJobs,
      jobsToday: await this.countJobsSince(tx, userId, window.dayStart),
      jobsThisMonth: await this.countMonthlyJobsSince(tx, userId, window.monthStart),
      storedBytes: stored.sumBytes ?? 0n,
    };
  }
}
