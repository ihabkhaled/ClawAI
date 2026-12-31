import { and, or } from '@prisma/orm-postgres/orm-client';
import { param } from '@prisma/orm-postgres/runtime';
import { Injectable } from '@nestjs/common';

import {
  HighlightAssetKind,
  HighlightJobStatus,
  HighlightUploadStatus,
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
    return this.prisma.transaction(async (tx) => {
      const userLock = `highlight:upload-user:${input.userId}`;
      await tx.execute(
        tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${userLock}, 0))`
          .affectedCount()
          .build(),
      );
      // A running job that already copied its file does not use up the user's room: the file is only
      // still there so that a retry can use it if the job fails (ADR-270).
      const copied = await tx.orm.public.HighlightJob.where({ userId: input.userId })
        .where((job) =>
          and(
            job.sourceUploadId.isNotNull(),
            job.status.notIn([...HIGHLIGHT_UPLOAD_ENDED_JOB_STATUSES]),
            job.assets.some({ kind: HighlightAssetKind.SOURCE, deletedAt: null }),
          ),
        )
        .select('sourceUploadId')
        .all();
      const held = await tx.orm.public.HighlightUpload.where({ userId: input.userId })
        .where((upload) =>
          and(
            upload.status.in([...HIGHLIGHT_UPLOAD_OPEN_STATUSES]),
            upload.id.notIn([
              ...replacedIds,
              ...copied.flatMap((job) => (job.sourceUploadId === null ? [] : [job.sourceUploadId])),
            ]),
          ),
        )
        .aggregate((agg) => ({ sumSizeBytes: agg.sumBigInt('sizeBytes') }));
      if ((held.sumSizeBytes ?? 0n) + input.sizeBytes > maxOpenBytes) return null;
      if (poolMaxBytes !== null) {
        await tx.execute(
          tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended('highlight:upload-pool', 0))`
            .affectedCount()
            .build(),
        );
        const all = await tx.orm.public.HighlightUpload.where((upload) =>
          and(
            upload.status.in([...HIGHLIGHT_UPLOAD_OPEN_STATUSES]),
            upload.id.notIn([...replacedIds]),
          ),
        ).aggregate((agg) => ({ sumSizeBytes: agg.sumBigInt('sizeBytes') }));
        if ((all.sumSizeBytes ?? 0n) + input.sizeBytes > poolMaxBytes) {
          return HIGHLIGHT_UPLOAD_POOL_FULL;
        }
      }
      return tx.orm.public.HighlightUpload.create({
        ...input,
        received: highlightUploadEmptyBitmap(input.totalChunks),
      });
    });
  }

  /** Uploads that never received a chunk and have not changed since `cutoff`, oldest first. */
  async untouchedSince(cutoff: Date, take: number): Promise<HighlightUntouchedUpload[]> {
    return this.prisma.query(
      this.prisma.raw.sql`SELECT id, received FROM highlight_uploads
          WHERE status = 'UPLOADING'::"HighlightUploadStatus"
            AND updated_at < ${param(cutoff, { codecId: 'pg/timestamp-date@1' })}
            AND bit_count(received) = 0
          ORDER BY updated_at ASC
          LIMIT ${take}::int`
        .returnsRow({ id: 'pg/text@1', received: 'pg/bytea@1' })
        .build(),
    );
  }

  /** Restarts the idle clock of an upload handed out again; false when it is no longer receiving. */
  async touchUntouched(userId: string, id: string): Promise<boolean> {
    const moved = await this.prisma.orm.public.HighlightUpload.where({
      id,
      userId,
      status: HighlightUploadStatus.UPLOADING,
    }).updateAndCount({ updatedAt: new Date() });
    return moved === 1;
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
    const moved = await this.prisma.orm.public.HighlightUpload.where({
      id,
      status: HighlightUploadStatus.UPLOADING,
    })
      .where((upload) => and(upload.received.eq(received), upload.updatedAt.lt(cutoff)))
      .updateAndCount({ status: HighlightUploadStatus.EXPIRED, updatedAt: new Date() });
    return moved === 1;
  }

  /** The user's own upload; another user's id is null, exactly as an unknown one. */
  findOwned(userId: string, id: string): Promise<HighlightUploadRow | null> {
    return this.prisma.orm.public.HighlightUpload.where({ id, userId }).first();
  }

  findById(id: string): Promise<HighlightUploadRow | null> {
    return this.prisma.orm.public.HighlightUpload.where({ id }).first();
  }

  async openOfUser(userId: string): Promise<HighlightUploadRow[]> {
    return this.prisma.orm.public.HighlightUpload.where({ userId })
      .where((upload) => upload.status.in([...HIGHLIGHT_UPLOAD_OPEN_STATUSES]))
      .all();
  }

  async openBytes(): Promise<bigint> {
    const total = await this.prisma.orm.public.HighlightUpload.where((upload) =>
      upload.status.in([...HIGHLIGHT_UPLOAD_OPEN_STATUSES]),
    ).aggregate((agg) => ({ sumSizeBytes: agg.sumBigInt('sizeBytes') }));
    return total.sumSizeBytes ?? 0n;
  }

  /** Uploads still receiving although they began before `cutoff`, oldest first. */
  async uploadingStartedBefore(cutoff: Date, take: number): Promise<HighlightUploadRow[]> {
    return this.prisma.orm.public.HighlightUpload.where({ status: HighlightUploadStatus.UPLOADING })
      .where((upload) => upload.createdAt.lt(cutoff))
      .orderBy((upload) => upload.createdAt.asc())
      .limit(take)
      .all();
  }

  countSince(userId: string, since: Date): Promise<number> {
    return this.prisma.orm.public.HighlightUpload.where({ userId })
      .where((upload) => upload.createdAt.gte(since))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /**
   * Marks chunk `index` received and returns the bitmap, in one statement, so parallel chunks never
   * overwrite each other. Null when the upload is not the user's or no longer receiving.
   */
  async markReceived(userId: string, id: string, index: number): Promise<Uint8Array | null> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`UPDATE highlight_uploads
        SET received = set_bit(received, ${index}::int, 1), updated_at = now()
        WHERE id = ${id} AND user_id = ${userId} AND status = 'UPLOADING'::"HighlightUploadStatus"
        RETURNING received`
        .returnsRow({ received: 'pg/bytea@1' })
        .build(),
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
    const moved = await this.prisma.orm.public.HighlightUpload.where({ id })
      .where((upload) => upload.status.in([...from]))
      .updateAndCount({ ...data, status: to, updatedAt: new Date() });
    return moved === 1;
  }

  /**
   * Queues the check for the isolated worker (ADR-259): UPLOADING to VALIDATING with the limits the worker
   * applies. Only the worker moves a row on from VALIDATING to READY (with `scanned_at`) or REJECTED.
   */
  async queueCheck(id: string, limits: HighlightUploadLimits): Promise<boolean> {
    const now = new Date();
    const moved = await this.prisma.orm.public.HighlightUpload.where({
      id,
      status: HighlightUploadStatus.UPLOADING,
    }).updateAndCount({
      status: HighlightUploadStatus.VALIDATING,
      checkMaxSeconds: limits.maxSeconds,
      checkMaxHeight: limits.maxHeight,
      checkMaxBytes: limits.maxBytes,
      checkQueuedAt: now,
      updatedAt: now,
    });
    return moved === 1;
  }

  /** Checks queued before `cutoff` that no worker finished (the backstop of the sweeper). */
  async staleChecks(cutoff: Date, take: number): Promise<HighlightUploadRow[]> {
    return this.prisma.orm.public.HighlightUpload.where({
      status: HighlightUploadStatus.VALIDATING,
    })
      .where((upload) =>
        or(
          upload.checkQueuedAt.lt(cutoff),
          and(upload.checkQueuedAt.isNull(), upload.updatedAt.lt(cutoff)),
        ),
      )
      .orderBy((upload) => upload.updatedAt.asc())
      .limit(take)
      .all();
  }

  /** True while any worker holds a check under a lease it still renews. */
  async hasLiveCheck(now: Date): Promise<boolean> {
    const held = (
      await this.prisma.orm.public.HighlightUpload.where({
        status: HighlightUploadStatus.VALIDATING,
      })
        .where((upload) => upload.checkLeaseExpiresAt.gt(now))
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return held > 0;
  }

  /** Refused uploads whose file may still be on the volume (the worker cannot delete it, the API does). */
  async recentlyRefused(since: Date, take: number): Promise<HighlightUploadRow[]> {
    return this.prisma.orm.public.HighlightUpload.where({ status: HighlightUploadStatus.REJECTED })
      .where((upload) => upload.updatedAt.gte(since))
      .orderBy((upload) => upload.updatedAt.asc())
      .limit(take)
      .all();
  }

  /** Rows that sat in `statuses` since before `cutoff`, oldest first. */
  async idleSince(
    statuses: readonly HighlightUploadStatus[],
    cutoff: Date,
    take: number,
  ): Promise<HighlightUploadRow[]> {
    return this.prisma.orm.public.HighlightUpload.where((upload) =>
      and(upload.status.in([...statuses]), upload.updatedAt.lt(cutoff)),
    )
      .orderBy((upload) => upload.updatedAt.asc())
      .limit(take)
      .all();
  }

  /** One page of READY uploads, by id: the sweeper walks all of them, kept files included. */
  async readyRows(take: number, afterId = ''): Promise<HighlightUploadRow[]> {
    return this.prisma.orm.public.HighlightUpload.where({ status: HighlightUploadStatus.READY })
      .where((upload) => upload.id.gt(afterId))
      .orderBy((upload) => upload.id.asc())
      .limit(take)
      .all();
  }

  /** The job that reads this upload, if any. */
  async jobOf(uploadId: string): Promise<HighlightUploadJob | null> {
    const job = await this.prisma.orm.public.HighlightJob.where({ sourceUploadId: uploadId })
      .select('status', 'finishedAt')
      .first();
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
    const job = await this.prisma.orm.public.HighlightJob.where({ id: jobId })
      .select('sourceUploadId')
      .first();
    return job?.sourceUploadId ?? null;
  }

  async idsOfUser(userId: string): Promise<Array<{ id: string }>> {
    return this.prisma.orm.public.HighlightUpload.where({ userId }).select('id').all();
  }

  async deleteRow(id: string): Promise<void> {
    await this.prisma.orm.public.HighlightUpload.where({ id }).deleteAndCount();
  }

  async deleteUserRows(userId: string): Promise<number> {
    const gone = await this.prisma.orm.public.HighlightUpload.where({ userId }).deleteAndCount();
    return gone;
  }

  async deleteRowsOlderThan(cutoff: Date): Promise<number> {
    const gone = await this.prisma.orm.public.HighlightUpload.where((upload) =>
      and(upload.status.notIn([...HIGHLIGHT_UPLOAD_OPEN_STATUSES]), upload.updatedAt.lt(cutoff)),
    ).deleteAndCount();
    return gone;
  }

  /** The ids among `ids` that have a row. */
  async existing(ids: readonly string[]): Promise<Set<string>> {
    const rows = await this.prisma.orm.public.HighlightUpload.where((upload) =>
      upload.id.in([...ids]),
    )
      .select('id')
      .all();
    return new Set(rows.map((row) => row.id));
  }
}
