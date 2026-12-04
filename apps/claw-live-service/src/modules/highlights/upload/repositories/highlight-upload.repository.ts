import { Injectable } from '@nestjs/common';

import {
  HighlightAssetKind,
  HighlightJobStatus,
  HighlightUploadStatus,
  Prisma,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_RETRYABLE_JOB_STATUSES } from '../../contracts/constants/highlight-retry.constants';
import { HIGHLIGHT_UPLOAD_POOL_FULL } from '../constants/highlight-upload.constants';
import {
  HIGHLIGHT_UPLOAD_ENDED_JOB_STATUSES,
  HIGHLIGHT_UPLOAD_OPEN_STATUSES,
} from '../constants/highlight-upload-status.constants';
import type {
  HighlightNewUpload,
  HighlightUntouchedUpload,
  HighlightUploadJob,
  HighlightUploadLimits,
  HighlightUploadRow,
} from '../types/highlight-upload.types';
import { highlightUploadEmptyBitmap } from '../utilities/highlight-upload-rules.utility';

/** `highlight_uploads`, owner-scoped: every read and write that a user triggers names the user. */
@Injectable()
export class HighlightUploadRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Creates the upload only if the user's open and queued uploads stay within `maxOpenBytes`; null
   * when they would not. `replacedIds` are the uploads the caller cancels once this one exists, so
   * they are not counted. The sum and the insert run under a per-user advisory lock, so parallel
   * creates (on any replica) cannot pass the cap together.
   *
   * `poolMaxBytes` (Free creates only) also bounds the open uploads of ALL users; it is summed under
   * one lock, so many accounts at once cannot pass it either. A full pool answers
   * HIGHLIGHT_UPLOAD_POOL_FULL and writes nothing.
   */
  createWithinUserLimit(
    input: HighlightNewUpload,
    maxOpenBytes: bigint,
    replacedIds: readonly string[],
    poolMaxBytes: bigint | null = null,
  ): Promise<HighlightUploadRow | typeof HIGHLIGHT_UPLOAD_POOL_FULL | null> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`highlight:upload-user:${input.userId}`}, 0))`,
      );
      // A running job that already copied its file does not use up the user's room: the file is only
      // still there so that a retry can use it if the job fails (ADR-270).
      const copied = await tx.highlightJob.findMany({
        where: {
          userId: input.userId,
          sourceUploadId: { not: null },
          status: { notIn: [...HIGHLIGHT_UPLOAD_ENDED_JOB_STATUSES] },
          assets: { some: { kind: HighlightAssetKind.SOURCE, deletedAt: null } },
        },
        select: { sourceUploadId: true },
      });
      const held = await tx.highlightUpload.aggregate({
        where: {
          userId: input.userId,
          status: { in: [...HIGHLIGHT_UPLOAD_OPEN_STATUSES] },
          id: {
            notIn: [
              ...replacedIds,
              ...copied.flatMap((job) => (job.sourceUploadId === null ? [] : [job.sourceUploadId])),
            ],
          },
        },
        _sum: { sizeBytes: true },
      });
      if ((held._sum.sizeBytes ?? 0n) + input.sizeBytes > maxOpenBytes) return null;
      if (poolMaxBytes !== null) {
        await tx.$executeRaw(
          Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended('highlight:upload-pool', 0))`,
        );
        const all = await tx.highlightUpload.aggregate({
          where: {
            status: { in: [...HIGHLIGHT_UPLOAD_OPEN_STATUSES] },
            id: { notIn: [...replacedIds] },
          },
          _sum: { sizeBytes: true },
        });
        if ((all._sum.sizeBytes ?? 0n) + input.sizeBytes > poolMaxBytes) {
          return HIGHLIGHT_UPLOAD_POOL_FULL;
        }
      }
      return tx.highlightUpload.create({
        data: { ...input, received: highlightUploadEmptyBitmap(input.totalChunks) },
      });
    });
  }

  /** Uploads that never received a chunk and have not changed since `cutoff`, oldest first. */
  untouchedSince(cutoff: Date, take: number): Promise<HighlightUntouchedUpload[]> {
    return this.prisma.$queryRaw<HighlightUntouchedUpload[]>(
      Prisma.sql`SELECT id, received FROM highlight_uploads
        WHERE status = 'UPLOADING'::"HighlightUploadStatus" AND updated_at < ${cutoff}
          AND bit_count(received) = 0
        ORDER BY updated_at ASC
        LIMIT ${take}::int`,
    );
  }

  /** Restarts the idle clock of an upload handed out again; false when it is no longer receiving. */
  async touchUntouched(userId: string, id: string): Promise<boolean> {
    const moved = await this.prisma.highlightUpload.updateMany({
      where: { id, userId, status: HighlightUploadStatus.UPLOADING },
      data: { updatedAt: new Date() },
    });
    return moved.count === 1;
  }

  /**
   * Expires an upload only while it still has no chunk and has not changed since `cutoff`: a chunk
   * that just landed, or a repeated create that just refreshed it, wins.
   */
  async expireUntouched(
    id: string,
    received: HighlightUntouchedUpload['received'],
    cutoff: Date,
  ): Promise<boolean> {
    const moved = await this.prisma.highlightUpload.updateMany({
      where: {
        id,
        status: HighlightUploadStatus.UPLOADING,
        received: { equals: received },
        updatedAt: { lt: cutoff },
      },
      data: { status: HighlightUploadStatus.EXPIRED, updatedAt: new Date() },
    });
    return moved.count === 1;
  }

  /** The user's own upload; another user's id is null, exactly as an unknown one. */
  findOwned(userId: string, id: string): Promise<HighlightUploadRow | null> {
    return this.prisma.highlightUpload.findFirst({ where: { id, userId } });
  }

  findById(id: string): Promise<HighlightUploadRow | null> {
    return this.prisma.highlightUpload.findUnique({ where: { id } });
  }

  openOfUser(userId: string): Promise<HighlightUploadRow[]> {
    return this.prisma.highlightUpload.findMany({
      where: { userId, status: { in: [...HIGHLIGHT_UPLOAD_OPEN_STATUSES] } },
    });
  }

  async openBytes(): Promise<bigint> {
    const total = await this.prisma.highlightUpload.aggregate({
      where: { status: { in: [...HIGHLIGHT_UPLOAD_OPEN_STATUSES] } },
      _sum: { sizeBytes: true },
    });
    return total._sum.sizeBytes ?? 0n;
  }

  /** Uploads still receiving although they began before `cutoff`, oldest first. */
  uploadingStartedBefore(cutoff: Date, take: number): Promise<HighlightUploadRow[]> {
    return this.prisma.highlightUpload.findMany({
      where: { status: HighlightUploadStatus.UPLOADING, createdAt: { lt: cutoff } },
      orderBy: { createdAt: 'asc' },
      take,
    });
  }

  countSince(userId: string, since: Date): Promise<number> {
    return this.prisma.highlightUpload.count({ where: { userId, createdAt: { gte: since } } });
  }

  /**
   * Marks chunk `index` received and returns the bitmap, in one statement, so parallel chunks never
   * overwrite each other. Null when the upload is not the user's or no longer receiving.
   */
  async markReceived(userId: string, id: string, index: number): Promise<Uint8Array | null> {
    const rows = await this.prisma.$queryRaw<Array<{ received: Uint8Array }>>(
      Prisma.sql`UPDATE highlight_uploads
        SET received = set_bit(received, ${index}::int, 1), updated_at = now()
        WHERE id = ${id} AND user_id = ${userId} AND status = 'UPLOADING'::"HighlightUploadStatus"
        RETURNING received`,
    );
    return rows[0]?.received ?? null;
  }

  /** Moves the upload from one of `from` to `to`; false when it was not in any of them. */
  async transition(
    id: string,
    from: readonly HighlightUploadStatus[],
    to: HighlightUploadStatus,
    data: Partial<Pick<HighlightUploadRow, 'failureCode'>> = {},
  ): Promise<boolean> {
    const moved = await this.prisma.highlightUpload.updateMany({
      where: { id, status: { in: [...from] } },
      data: { ...data, status: to, updatedAt: new Date() },
    });
    return moved.count === 1;
  }

  /**
   * Queues the check for the isolated worker (ADR-259): UPLOADING to VALIDATING with the limits the worker
   * applies. Only the worker moves a row on from VALIDATING to READY (with `scanned_at`) or REJECTED.
   */
  async queueCheck(id: string, limits: HighlightUploadLimits): Promise<boolean> {
    const now = new Date();
    const moved = await this.prisma.highlightUpload.updateMany({
      where: { id, status: HighlightUploadStatus.UPLOADING },
      data: {
        status: HighlightUploadStatus.VALIDATING,
        checkMaxSeconds: limits.maxSeconds,
        checkMaxHeight: limits.maxHeight,
        checkMaxBytes: limits.maxBytes,
        checkQueuedAt: now,
        updatedAt: now,
      },
    });
    return moved.count === 1;
  }

  /** Checks queued before `cutoff` that no worker finished (the backstop of the sweeper). */
  staleChecks(cutoff: Date, take: number): Promise<HighlightUploadRow[]> {
    return this.prisma.highlightUpload.findMany({
      where: {
        status: HighlightUploadStatus.VALIDATING,
        OR: [{ checkQueuedAt: { lt: cutoff } }, { checkQueuedAt: null, updatedAt: { lt: cutoff } }],
      },
      orderBy: { updatedAt: 'asc' },
      take,
    });
  }

  /** True while any worker holds a check under a lease it still renews. */
  async hasLiveCheck(now: Date): Promise<boolean> {
    const held = await this.prisma.highlightUpload.count({
      where: { status: HighlightUploadStatus.VALIDATING, checkLeaseExpiresAt: { gt: now } },
    });
    return held > 0;
  }

  /** Refused uploads whose file may still be on the volume (the worker cannot delete it, the API does). */
  recentlyRefused(since: Date, take: number): Promise<HighlightUploadRow[]> {
    return this.prisma.highlightUpload.findMany({
      where: { status: HighlightUploadStatus.REJECTED, updatedAt: { gte: since } },
      orderBy: { updatedAt: 'asc' },
      take,
    });
  }

  /** Rows that sat in `statuses` since before `cutoff`, oldest first. */
  idleSince(
    statuses: readonly HighlightUploadStatus[],
    cutoff: Date,
    take: number,
  ): Promise<HighlightUploadRow[]> {
    return this.prisma.highlightUpload.findMany({
      where: { status: { in: [...statuses] }, updatedAt: { lt: cutoff } },
      orderBy: { updatedAt: 'asc' },
      take,
    });
  }

  /** One page of READY uploads, by id: the sweeper walks all of them, kept files included. */
  readyRows(take: number, afterId = ''): Promise<HighlightUploadRow[]> {
    return this.prisma.highlightUpload.findMany({
      where: { status: HighlightUploadStatus.READY, id: { gt: afterId } },
      orderBy: { id: 'asc' },
      take,
    });
  }

  /** The job that reads this upload, if any. */
  async jobOf(uploadId: string): Promise<HighlightUploadJob | null> {
    const job = await this.prisma.highlightJob.findUnique({
      where: { sourceUploadId: uploadId },
      select: { status: true, finishedAt: true },
    });
    if (job === null) return null;
    return {
      isEnded: HIGHLIGHT_UPLOAD_ENDED_JOB_STATUSES.includes(job.status),
      isDeleting: job.status === HighlightJobStatus.DELETING,
      isRetryable: HIGHLIGHT_RETRYABLE_JOB_STATUSES.includes(job.status),
      finishedAt: job.finishedAt,
    };
  }

  /** The upload a job reads, read before the job's rows are deleted. */
  async uploadIdOfJob(jobId: string): Promise<string | null> {
    const job = await this.prisma.highlightJob.findUnique({
      where: { id: jobId },
      select: { sourceUploadId: true },
    });
    return job?.sourceUploadId ?? null;
  }

  idsOfUser(userId: string): Promise<Array<{ id: string }>> {
    return this.prisma.highlightUpload.findMany({ where: { userId }, select: { id: true } });
  }

  async deleteRow(id: string): Promise<void> {
    await this.prisma.highlightUpload.deleteMany({ where: { id } });
  }

  async deleteUserRows(userId: string): Promise<number> {
    const gone = await this.prisma.highlightUpload.deleteMany({ where: { userId } });
    return gone.count;
  }

  async deleteRowsOlderThan(cutoff: Date): Promise<number> {
    const gone = await this.prisma.highlightUpload.deleteMany({
      where: { status: { notIn: [...HIGHLIGHT_UPLOAD_OPEN_STATUSES] }, updatedAt: { lt: cutoff } },
    });
    return gone.count;
  }

  /** The ids among `ids` that have a row. */
  async existing(ids: readonly string[]): Promise<Set<string>> {
    const rows = await this.prisma.highlightUpload.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true },
    });
    return new Set(rows.map((row) => row.id));
  }
}
