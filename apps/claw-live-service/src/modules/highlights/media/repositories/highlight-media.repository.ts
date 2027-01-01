import { and } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { type HighlightAsset, type HighlightAssetKind } from '../../../../generated/prisma';
import type { PrismaSession } from '../../../../generated/prisma/client';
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
  withDiskLock<TResult>(work: (tx: PrismaSession) => Promise<TResult>): Promise<TResult> {
    return this.prisma.transaction(
      async (tx) => {
        await tx.execute(
          tx.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${HIGHLIGHT_DISK_LOCK_KEY}))`
            .affectedCount()
            .build(),
        );
        return work(tx);
      },
      { timeout: HIGHLIGHT_DISK_TRANSACTION_TIMEOUT_MS },
    );
  }

  async reservedBytes(jobId: string, tx: PrismaSession = this.prisma): Promise<bigint> {
    const job = await tx.orm.public.HighlightJob.where({ id: jobId })
      .select('reservedDiskBytes')
      .first();
    return job?.reservedDiskBytes ?? 0n;
  }

  async jobExists(jobId: string, tx: PrismaSession): Promise<boolean> {
    const job = await tx.orm.public.HighlightJob.where({ id: jobId }).select('id').first();
    return job !== null;
  }

  async setReservation(
    jobId: string,
    bytes: bigint,
    tx: PrismaSession = this.prisma,
  ): Promise<void> {
    await tx.orm.public.HighlightJob.where({ id: jobId }).updateAndCount({
      reservedDiskBytes: bytes,
    });
  }

  async reservations(tx: PrismaSession = this.prisma): Promise<HighlightDiskReservation[]> {
    const rows = await tx.orm.public.HighlightJob.where((job) =>
      and(job.reservedDiskBytes.gt(0n), job.status.in([...HIGHLIGHT_RESERVING_STATUSES])),
    )
      .select('id', 'reservedDiskBytes')
      .all();
    return rows.map((row) => ({ jobId: row.id, reservedBytes: row.reservedDiskBytes }));
  }

  /** The live asset bytes of every job that has any. */
  async assetBytesByJob(tx: PrismaSession = this.prisma): Promise<HighlightDiskAssetBytes[]> {
    const rows = await tx.orm.public.HighlightAsset.where({ deletedAt: null })
      .groupBy('jobId')
      .aggregate((agg) => ({ sumBytes: agg.sumBigInt('bytes') }));
    return rows.map((row) => ({ jobId: row.jobId, bytes: row.sumBytes ?? 0n }));
  }

  /** The signals of one bucket; a unit that runs again replaces its row. */
  async saveSignalBucket(
    tx: FencedTx,
    jobId: string,
    bucketIndex: number,
    data: HighlightSignalBucketData,
  ): Promise<void> {
    await tx.orm.public.HighlightSignalBucket.upsert({
      create: { jobId, bucketIndex, data },
      update: { data },
      conflictOn: ['jobId', 'bucketIndex'],
    });
  }

  findByPath(tx: FencedTx, relativePath: string): Promise<HighlightAsset | null> {
    return tx.orm.public.HighlightAsset.where({ relativePath }).first();
  }

  createAsset(tx: FencedTx, asset: HighlightNewAsset): Promise<HighlightAsset> {
    return tx.orm.public.HighlightAsset.create({ ...asset });
  }

  /** A rebuilt file replaces its row's facts and is live again. */
  replaceAsset(tx: FencedTx, id: string, asset: HighlightNewAsset): Promise<HighlightAsset> {
    return tx.orm.public.HighlightAsset.where({ id })
      .updateFirst({ ...asset, deletedAt: null })
      .then((row) => requireRow(row, 'HighlightAsset'));
  }

  newestAsset(jobId: string, kind: HighlightAssetKind): Promise<HighlightAsset | null> {
    return this.prisma.orm.public.HighlightAsset.where({ jobId, kind, deletedAt: null })
      .orderBy([(asset) => asset.createdAt.desc(), (asset) => asset.id.desc()])
      .first();
  }

  async liveAssets(jobId: string, kinds: readonly HighlightAssetKind[]): Promise<HighlightAsset[]> {
    return this.prisma.orm.public.HighlightAsset.where({ jobId, deletedAt: null })
      .where((asset) => asset.kind.in([...kinds]))
      .orderBy((asset) => asset.relativePath.asc())
      .all();
  }

  /** Marks the job's assets (all, or those with these ids) as gone. */
  async markDeleted(jobId: string, ids: readonly string[] | null, at: Date): Promise<void> {
    await this.prisma.orm.public.HighlightAsset.where({ jobId, deletedAt: null })
      .with((query) => (ids === null ? query : query.where((asset) => asset.id.in([...ids]))))
      .updateAndCount({ deletedAt: at });
  }
}
