// A temp highlight volume with an in-memory media repository, for the media specs.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { HighlightAsset, HighlightAssetKind } from '../../../../../generated/prisma';
import type { HighlightNewAsset } from '../../../contracts/types/highlight-media.types';
import type { FencedTx } from '../../../contracts/types/highlight-stage.types';
import type { HighlightSignalBucketData } from '../../../contracts/types/highlight-signal.types';
import { HighlightMediaFilesAdapter } from '../../adapters/highlight-media-files.adapter';
import type { HighlightMediaRepository } from '../../repositories/highlight-media.repository';
import { HighlightMediaWorkspaceService } from '../../services/highlight-media-workspace.service';
import type {
  HighlightDiskAssetBytes,
  HighlightDiskReservation,
} from '../../types/highlight-media-module.types';
import type { HighlightMediaTestWorld } from './highlight-media-world.types';

export const TX = {} as FencedTx;

export class FakeMediaRepository {
  readonly assets: HighlightAsset[] = [];
  readonly jobs = new Map<string, { reserved: bigint; open: boolean }>([
    ['job1', { reserved: 0n, open: true }],
    ['job2', { reserved: 0n, open: true }],
  ]);
  readonly buckets = new Map<string, HighlightSignalBucketData>();
  locks = 0;
  private next = 0;

  withDiskLock<TResult>(work: (tx: never) => Promise<TResult>): Promise<TResult> {
    this.locks += 1;
    return work(TX as never);
  }

  reservedBytes(jobId: string): Promise<bigint> {
    return Promise.resolve(this.jobs.get(jobId)?.reserved ?? 0n);
  }

  jobExists(jobId: string): Promise<boolean> {
    return Promise.resolve(this.jobs.has(jobId));
  }

  setReservation(jobId: string, bytes: bigint): Promise<void> {
    const job = this.jobs.get(jobId);
    if (job) job.reserved = bytes;
    return Promise.resolve();
  }

  reservations(): Promise<HighlightDiskReservation[]> {
    return Promise.resolve(
      [...this.jobs.entries()]
        .filter(([, job]) => job.open && job.reserved > 0n)
        .map(([jobId, job]) => ({ jobId, reservedBytes: job.reserved })),
    );
  }

  assetBytesByJob(): Promise<HighlightDiskAssetBytes[]> {
    const totals = new Map<string, bigint>();
    for (const asset of this.assets.filter((row) => row.deletedAt === null)) {
      totals.set(asset.jobId, (totals.get(asset.jobId) ?? 0n) + asset.bytes);
    }
    return Promise.resolve([...totals].map(([jobId, bytes]) => ({ jobId, bytes })));
  }

  findByPath(_tx: FencedTx, relativePath: string): Promise<HighlightAsset | null> {
    return Promise.resolve(this.assets.find((row) => row.relativePath === relativePath) ?? null);
  }

  createAsset(_tx: FencedTx, asset: HighlightNewAsset): Promise<HighlightAsset> {
    this.next += 1;
    const row = {
      ...asset,
      id: `asset${String(this.next)}`,
      deletedAt: null,
      createdAt: new Date(),
    } as HighlightAsset;
    this.assets.push(row);
    return Promise.resolve(row);
  }

  replaceAsset(_tx: FencedTx, id: string, asset: HighlightNewAsset): Promise<HighlightAsset> {
    const row = this.assets.find((entry) => entry.id === id);
    if (!row) throw new Error('no such asset');
    Object.assign(row, asset, { deletedAt: null });
    return Promise.resolve(row);
  }

  newestAsset(jobId: string, kind: HighlightAssetKind): Promise<HighlightAsset | null> {
    const rows = this.live(jobId, [kind]);
    return Promise.resolve(rows.at(-1) ?? null);
  }

  liveAssets(jobId: string, kinds: readonly HighlightAssetKind[]): Promise<HighlightAsset[]> {
    return Promise.resolve(this.live(jobId, kinds));
  }

  markDeleted(jobId: string, ids: readonly string[] | null, at: Date): Promise<void> {
    for (const row of this.assets) {
      const chosen = ids === null || ids.includes(row.id);
      if (row.jobId === jobId && chosen && row.deletedAt === null) row.deletedAt = at;
    }
    return Promise.resolve();
  }

  saveSignalBucket(
    _tx: FencedTx,
    jobId: string,
    bucketIndex: number,
    data: HighlightSignalBucketData,
  ): Promise<void> {
    this.buckets.set(`${jobId}:${String(bucketIndex)}`, data);
    return Promise.resolve();
  }

  private live(jobId: string, kinds: readonly HighlightAssetKind[]): HighlightAsset[] {
    return this.assets.filter(
      (row) => row.jobId === jobId && kinds.includes(row.kind) && row.deletedAt === null,
    );
  }
}

export async function createMediaWorld(
  policyConfig: Record<string, unknown> = {},
): Promise<HighlightMediaTestWorld> {
  const root = await mkdtemp(join(tmpdir(), 'highlight-media-'));
  const files = new HighlightMediaFilesAdapter();
  const repository = new FakeMediaRepository();
  const config = {
    diskBudgetBytes: 1_000_000,
    minFreeDiskBytes: 0,
    ffmpegThreads: 2,
    deniedPlatforms: [] as string[],
    ...policyConfig,
  };
  const policy = {
    active: vi.fn(() => Promise.resolve({ version: 1, config })),
    byVersion: vi.fn(),
    planPolicy: vi.fn(),
    invalidate: vi.fn(),
  };
  const workspace = new HighlightMediaWorkspaceService(
    root,
    files,
    repository as unknown as HighlightMediaRepository,
    policy as never,
  );
  return {
    root,
    files,
    repository,
    policy,
    config,
    workspace,
    remove: () => rm(root, { recursive: true, force: true }),
  };
}
