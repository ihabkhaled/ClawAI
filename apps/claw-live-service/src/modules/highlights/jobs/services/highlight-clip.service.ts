import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
  type HighlightClipListResponse,
  type HighlightClipView,
  HighlightErrorCode,
  type HighlightUpdateClipRequest,
  HighlightClipStatus as HighlightWireClipStatus,
} from '@claw/shared-types';

import { HighlightClipStatus } from '../../../../generated/prisma';
import {
  HIGHLIGHT_CLIP_STORE_PORT,
  HIGHLIGHT_PUBLICATION_PORT,
  HIGHLIGHT_TIKTOK_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { isHighlightResultsExpired } from '../../contracts/utilities/highlight-result-retention.utility';
import type { ClipStorePort } from '../../contracts/ports/highlight-clip-store.port';
import type { PublicationPort } from '../../contracts/ports/highlight-publication.port';
import type { HighlightTiktokPort } from '../../contracts/ports/highlight-tiktok.port';
import { HighlightClipRepository } from '../repositories/highlight-clip.repository';
import type {
  HighlightClipRow,
  HighlightRemovableAsset,
} from '../types/highlight-clip-records.types';
import { highlightClipTextChange } from '../utilities/highlight-clip-text.utility';
import { toHighlightClipView } from '../utilities/highlight-clip-view.utility';
import { HighlightLiveUpdatesService } from './highlight-live-updates.service';

/**
 * A user's own clips: read, edit the three text fields, delete. All of it stays available when the
 * feature is off, so people can take and remove their clips. Once a job's download time is over its
 * clips read as expired and cannot be edited (ADR-249); delete still works.
 */
@Injectable()
export class HighlightClipService {
  private readonly logger = new Logger(HighlightClipService.name);

  constructor(
    private readonly clips: HighlightClipRepository,
    private readonly updates: HighlightLiveUpdatesService,
    @Optional()
    @Inject(HIGHLIGHT_PUBLICATION_PORT)
    private readonly publications?: PublicationPort,
    @Optional()
    @Inject(HIGHLIGHT_CLIP_STORE_PORT)
    private readonly store?: ClipStorePort,
    @Optional()
    @Inject(HIGHLIGHT_TIKTOK_PORT)
    private readonly tiktok?: HighlightTiktokPort,
  ) {}

  async list(userId: string, jobId: string): Promise<HighlightClipListResponse> {
    if (!(await this.clips.ownsJob(userId, jobId))) throw this.notFound();
    const [rows, publications] = await Promise.all([
      this.clips.listForJob(userId, jobId),
      this.clips.listPublications(userId, jobId),
    ]);
    return { items: rows.map((row) => toHighlightClipView(row, publications)) };
  }

  /** A stale `copyVersion` is a 409, so one edit never silently overwrites another. */
  async update(
    userId: string,
    clipId: string,
    request: HighlightUpdateClipRequest,
  ): Promise<HighlightClipView> {
    const current = await this.visible(userId, clipId);
    if (isHighlightResultsExpired(current.job, new Date())) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_RESULTS_EXPIRED);
    }
    const change = highlightClipTextChange(request);
    if (change === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CLIP_TEXT_INVALID);
    }
    const saved = await this.clips.updateText({
      userId,
      clipId,
      copyVersion: request.copyVersion,
      change,
    });
    if (!saved) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CLIP_VERSION_CONFLICT);
    const row = await this.visible(userId, clipId);
    const publications = await this.clips.listPublications(userId, row.jobId);
    return toHighlightClipView(row, publications);
  }

  /**
   * Idempotent. The clip's uploads are stopped first: if that fails nothing is deleted, so no
   * upload or TikTok post of a deleted clip goes ahead. A published video stays where it is.
   */
  async remove(userId: string, clipId: string): Promise<void> {
    const row = await this.clips.findOwned(userId, clipId);
    if (row === null) throw this.notFound();
    if (row.status === HighlightClipStatus.DELETED) return;
    await this.publications?.cancelForClip(clipId);
    await this.tiktok?.cancelForClip(clipId);
    const assets = await this.clips.markDeleted(row, new Date());
    await this.removeFiles(assets);
    await this.updates.clipUpdated(row.jobId, {
      clipId,
      rank: row.rank,
      status: HighlightWireClipStatus.DELETED,
      renditions: [],
    });
  }

  private async visible(userId: string, clipId: string): Promise<HighlightClipRow> {
    const row = await this.clips.findOwned(userId, clipId);
    if (row === null || row.status === HighlightClipStatus.DELETED) throw this.notFound();
    return row;
  }

  /** A file that stays is already due, so the retention sweeper retries it. */
  private async removeFiles(assets: readonly HighlightRemovableAsset[]): Promise<void> {
    if (this.store === undefined) return;
    for (const asset of assets) {
      try {
        await this.store.delete(asset.relativePath);
        await this.clips.markAssetRemoved(asset.id, new Date());
      } catch {
        this.logger.warn(`clip asset ${asset.id} was not removed; the sweeper retries it`);
      }
    }
  }

  private notFound(): HighlightError {
    return new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
  }
}
