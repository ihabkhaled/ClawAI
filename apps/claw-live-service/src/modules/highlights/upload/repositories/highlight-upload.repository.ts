import { Injectable } from '@nestjs/common';

import { HighlightAssetKind, HighlightUploadStatus, Prisma } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  HIGHLIGHT_UPLOAD_ENDED_JOB_STATUSES,
  HIGHLIGHT_UPLOAD_OPEN_STATUSES,
} from '../constants/highlight-upload-status.constants';
import type {
  HighlightNewUpload,
  HighlightUploadFacts,
  HighlightUploadJob,
  HighlightUploadRow,
} from '../types/highlight-upload.types';
import { highlightUploadEmptyBitmap } from '../utilities/highlight-upload-rules.utility';

/** `highlight_uploads`, owner-scoped: every read and write that a user triggers names the user. */
@Injectable()
export class HighlightUploadRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(input: HighlightNewUpload): Promise<HighlightUploadRow> {
    return this.prisma.highlightUpload.create({
      data: { ...input, received: highlightUploadEmptyBitmap(input.totalChunks) },
    });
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

  async markReady(id: string, facts: HighlightUploadFacts): Promise<boolean> {
    const moved = await this.prisma.highlightUpload.updateMany({
      where: { id, status: HighlightUploadStatus.VALIDATING },
      data: { ...facts, status: HighlightUploadStatus.READY, updatedAt: new Date() },
    });
    return moved.count === 1;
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

  readyRows(take: number): Promise<HighlightUploadRow[]> {
    return this.prisma.highlightUpload.findMany({
      where: { status: HighlightUploadStatus.READY },
      orderBy: { updatedAt: 'asc' },
      take,
    });
  }

  /** The job that reads this upload, if any. */
  async jobOf(uploadId: string): Promise<HighlightUploadJob | null> {
    const job = await this.prisma.highlightJob.findUnique({
      where: { sourceUploadId: uploadId },
      select: {
        status: true,
        assets: {
          where: { kind: HighlightAssetKind.SOURCE, deletedAt: null },
          select: { id: true },
          take: 1,
        },
      },
    });
    if (job === null) return null;
    return {
      isEnded: HIGHLIGHT_UPLOAD_ENDED_JOB_STATUSES.includes(job.status),
      hasSourceAsset: job.assets.length > 0,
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
