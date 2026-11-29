import { Injectable } from '@nestjs/common';

import { type HighlightAsset, type HighlightAssetKind, Prisma } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { HighlightNewAsset } from '../../contracts/types/highlight-media.types';
import type { HighlightSignalBucketData } from '../../contracts/types/highlight-signal.types';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_DISK_LOCK_KEY,
  HIGHLIGHT_DISK_TRANSACTION_TIMEOUT_MS,
  HIGHLIGHT_RESERVING_STATUSES,
} from '../constants/highlight-media.constants';
import type {
  HighlightDiskAssetBytes,
  HighlightDiskReservation,
} from '../types/highlight-media-module.types';

/** The rows of the disk budget, the assets and the signal buckets. */
@Injectable()
export class HighlightMediaRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Runs `work` while holding the one disk-budget advisory lock (released at commit). */
  withDiskLock<TResult>(
    work: (tx: Prisma.TransactionClient) => Promise<TResult>,
  ): Promise<TResult> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw(
          Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${HIGHLIGHT_DISK_LOCK_KEY}))`,
        );
        return work(tx);
      },
      { timeout: HIGHLIGHT_DISK_TRANSACTION_TIMEOUT_MS },
    );
  }

  async reservedBytes(jobId: string, tx: Prisma.TransactionClient = this.prisma): Promise<bigint> {
    const job = await tx.highlightJob.findUnique({
      where: { id: jobId },
      select: { reservedDiskBytes: true },
    });
    return job?.reservedDiskBytes ?? 0n;
  }

  async jobExists(jobId: string, tx: Prisma.TransactionClient): Promise<boolean> {
    const job = await tx.highlightJob.findUnique({ where: { id: jobId }, select: { id: true } });
    return job !== null;
  }

  async setReservation(
    jobId: string,
    bytes: bigint,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    await tx.highlightJob.updateMany({ where: { id: jobId }, data: { reservedDiskBytes: bytes } });
  }

  async reservations(
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<HighlightDiskReservation[]> {
    const rows = await tx.highlightJob.findMany({
      where: { reservedDiskBytes: { gt: 0n }, status: { in: [...HIGHLIGHT_RESERVING_STATUSES] } },
      select: { id: true, reservedDiskBytes: true },
    });
    return rows.map((row) => ({ jobId: row.id, reservedBytes: row.reservedDiskBytes }));
  }

  /** The live asset bytes of every job that has any. */
  async assetBytesByJob(
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<HighlightDiskAssetBytes[]> {
    const rows = await tx.highlightAsset.groupBy({
      by: ['jobId'],
      where: { deletedAt: null },
      _sum: { bytes: true },
    });
    return rows.map((row) => ({ jobId: row.jobId, bytes: row._sum.bytes ?? 0n }));
  }

  /** The signals of one bucket; a unit that runs again replaces its row. */
  async saveSignalBucket(
    tx: FencedTx,
    jobId: string,
    bucketIndex: number,
    data: HighlightSignalBucketData,
  ): Promise<void> {
    await tx.highlightSignalBucket.upsert({
      where: { jobId_bucketIndex: { jobId, bucketIndex } },
      create: { jobId, bucketIndex, data },
      update: { data },
    });
  }

  findByPath(tx: FencedTx, relativePath: string): Promise<HighlightAsset | null> {
    return tx.highlightAsset.findUnique({ where: { relativePath } });
  }

  createAsset(tx: FencedTx, asset: HighlightNewAsset): Promise<HighlightAsset> {
    return tx.highlightAsset.create({ data: { ...asset } });
  }

  /** A rebuilt file replaces its row's facts and is live again. */
  replaceAsset(tx: FencedTx, id: string, asset: HighlightNewAsset): Promise<HighlightAsset> {
    return tx.highlightAsset.update({ where: { id }, data: { ...asset, deletedAt: null } });
  }

  newestAsset(jobId: string, kind: HighlightAssetKind): Promise<HighlightAsset | null> {
    return this.prisma.highlightAsset.findFirst({
      where: { jobId, kind, deletedAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  liveAssets(jobId: string, kinds: readonly HighlightAssetKind[]): Promise<HighlightAsset[]> {
    return this.prisma.highlightAsset.findMany({
      where: { jobId, kind: { in: [...kinds] }, deletedAt: null },
      orderBy: { relativePath: 'asc' },
    });
  }

  /** Marks the job's assets (all, or those with these ids) as gone. */
  async markDeleted(jobId: string, ids: readonly string[] | null, at: Date): Promise<void> {
    await this.prisma.highlightAsset.updateMany({
      where: { jobId, deletedAt: null, ...(ids === null ? {} : { id: { in: [...ids] } }) },
      data: { deletedAt: at },
    });
  }
}
