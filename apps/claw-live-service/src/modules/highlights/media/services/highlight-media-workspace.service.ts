import { join } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';
import { Inject, Injectable, Logger } from '@nestjs/common';

import type { HighlightAssetKind } from '../../../../generated/prisma';
import {
  HIGHLIGHT_CLIPS_DIRECTORY,
  HIGHLIGHT_WORK_DIRECTORY,
} from '../../contracts/constants/highlight-storage.constants';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { requireHighlightYoutubeDownload } from '../../contracts/utilities/highlight-youtube-download.utility';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { MediaWorkspacePort } from '../../contracts/ports/highlight-media-workspace.port';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type {
  HighlightAssetRef,
  HighlightDiskUsage,
  HighlightFileDigest,
  HighlightNewAsset,
} from '../../contracts/types/highlight-media.types';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import { HighlightMediaFilesAdapter } from '../adapters/highlight-media-files.adapter';
import {
  HIGHLIGHT_CLIP_AREA_KINDS,
  HIGHLIGHT_MEDIA_ROOT,
  HIGHLIGHT_WORK_AREA_KINDS,
} from '../constants/highlight-media.constants';
import { HighlightMediaRepository } from '../repositories/highlight-media.repository';
import { toHighlightAssetRef } from '../utilities/highlight-asset.utility';
import { highlightDiskAdmits, highlightDiskTotals } from '../utilities/highlight-disk.utility';
import {
  highlightAssetPath,
  highlightJobAreaPath,
  highlightPathInside,
  highlightWorkFilePath,
  isHighlightPathId,
} from '../utilities/highlight-media-path.utility';

/**
 * Disk reservations, job paths and assets. Reading and removing work on the API container too,
 * which has no work volume: a folder that is not there is simply done.
 */
@Injectable()
export class HighlightMediaWorkspaceService implements MediaWorkspacePort {
  private readonly logger = new Logger(HighlightMediaWorkspaceService.name);

  constructor(
    @Inject(HIGHLIGHT_MEDIA_ROOT) private readonly root: string,
    private readonly files: HighlightMediaFilesAdapter,
    private readonly repository: HighlightMediaRepository,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
  ) {}

  /** The active policy's budget and floor. An unmeasurable volume refuses. */
  async reserveDisk(jobId: string, bytes: bigint): Promise<boolean> {
    if (!isHighlightPathId(jobId) || bytes < 0n) return false;
    const { config } = await this.policy.active();
    const freeBytes = await this.files.freeBytes(join(this.root, HIGHLIGHT_WORK_DIRECTORY));
    if (freeBytes === null) {
      this.logger.warn('disk reservation refused: free space could not be measured');
      return false;
    }
    return this.repository.withDiskLock(async (tx) => {
      if (!(await this.repository.jobExists(jobId, tx))) return false;
      const admitted = highlightDiskAdmits({
        jobId,
        bytes,
        freeBytes,
        budgetBytes: BigInt(config.diskBudgetBytes),
        minFreeBytes: BigInt(config.minFreeDiskBytes),
        reservations: await this.repository.reservations(tx),
        assets: await this.repository.assetBytesByJob(tx),
      });
      if (admitted) await this.repository.setReservation(jobId, bytes, tx);
      return admitted;
    });
  }

  /** Throws when the ACTIVE policy no longer lets this address be downloaded (ADR-272). */
  async requireDownloadAllowed(watchUrl: string): Promise<void> {
    const { config } = await this.policy.active();
    requireHighlightYoutubeDownload(config, watchUrl);
  }

  releaseDisk(jobId: string): Promise<void> {
    return this.repository.setReservation(jobId, 0n);
  }

  /** What this job has reserved (not part of the port: ACQUIRE reserves again only when 0). */
  reservedBytes(jobId: string): Promise<bigint> {
    return this.repository.reservedBytes(jobId);
  }

  async jobDirectory(jobId: string): Promise<string> {
    const path = highlightJobAreaPath(this.root, HIGHLIGHT_WORK_DIRECTORY, jobId);
    if (!(await this.files.ensureDirectory(path))) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    }
    return path;
  }

  workFilePath(jobId: string, name: string, generation?: number): string {
    return highlightWorkFilePath(this.root, jobId, name, generation);
  }

  /**
   * The same path again replaces the row (a rebuilt work file). A deleted clip file is never
   * brought back, and another job's path is never taken over.
   */
  async registerAsset(tx: FencedTx, asset: HighlightNewAsset): Promise<HighlightAssetRef> {
    highlightAssetPath(this.root, asset.jobId, asset.kind, asset.relativePath);
    const existing = await this.repository.findByPath(tx, asset.relativePath);
    if (existing === null) return toHighlightAssetRef(await this.repository.createAsset(tx, asset));
    const revivesClip = existing.deletedAt !== null && HIGHLIGHT_CLIP_AREA_KINDS.has(existing.kind);
    if (existing.jobId !== asset.jobId || revivesClip) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    }
    return toHighlightAssetRef(await this.repository.replaceAsset(tx, existing.id, asset));
  }

  async findAsset(jobId: string, kind: HighlightAssetKind): Promise<HighlightAssetRef | null> {
    const row = await this.repository.newestAsset(jobId, kind);
    return row === null ? null : toHighlightAssetRef(row);
  }

  async listAssets(jobId: string, kind: HighlightAssetKind): Promise<HighlightAssetRef[]> {
    const rows = await this.repository.liveAssets(jobId, [kind]);
    return rows.map((row) => toHighlightAssetRef(row));
  }

  async openAsset(asset: HighlightAssetRef): Promise<string> {
    const path = highlightAssetPath(this.root, asset.jobId, asset.kind, asset.relativePath);
    const bytes = await this.files.fileBytes(path);
    if (bytes !== asset.bytes || !(await this.files.resolvesInside(this.root, path))) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_ASSET_MISSING);
    }
    return path;
  }

  async describeFile(path: string): Promise<HighlightFileDigest> {
    const inside = highlightPathInside(this.root, path);
    if ((await this.files.fileBytes(inside)) === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_ASSET_MISSING);
    }
    return this.files.digest(inside);
  }

  /**
   * Without `kinds`: both job folders, files nobody registered included. With every work kind:
   * the whole work folder. Otherwise only the files of those assets.
   */
  async removeJobFiles(jobId: string, kinds?: readonly HighlightAssetKind[]): Promise<void> {
    if (!isHighlightPathId(jobId)) return;
    if (kinds === undefined) {
      await this.removeArea(HIGHLIGHT_WORK_DIRECTORY, jobId);
      await this.removeArea(HIGHLIGHT_CLIPS_DIRECTORY, jobId);
      await this.repository.markDeleted(jobId, null, new Date());
      return;
    }
    const assets = await this.repository.liveAssets(jobId, kinds);
    if (HIGHLIGHT_WORK_AREA_KINDS.every((kind) => kinds.includes(kind))) {
      await this.removeArea(HIGHLIGHT_WORK_DIRECTORY, jobId);
    }
    for (const asset of assets) {
      await this.files.removeFile(
        highlightAssetPath(this.root, jobId, asset.kind, asset.relativePath),
      );
    }
    await this.repository.markDeleted(
      jobId,
      assets.map((asset) => asset.id),
      new Date(),
    );
  }

  async diskUsage(): Promise<HighlightDiskUsage> {
    const [reservations, assets, freeBytes] = await Promise.all([
      this.repository.reservations(),
      this.repository.assetBytesByJob(),
      this.files.freeBytes(this.root),
    ]);
    return { usedBytes: highlightDiskTotals(reservations, assets).usedBytes, freeBytes };
  }

  private removeArea(area: string, jobId: string): Promise<void> {
    return this.files.removeTree(highlightJobAreaPath(this.root, area, jobId));
  }
}
