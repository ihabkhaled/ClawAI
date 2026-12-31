import { and } from '@prisma/orm-postgres/orm-client';
import { requireRow, withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import type { HighlightPublicationRow } from '../../shared/types/highlight-publication-row.types';
import { highlightPublicationRows } from '../../shared/utilities/highlight-publication-query.utility';
import {
  HighlightClipStatus,
  HighlightJobStatus,
  HighlightRenditionStatus,
} from '../../../../generated/prisma';
import { type PrismaModels } from '../../../../generated/prisma/client';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { highlightLiveResultsCondition } from '../../contracts/utilities/highlight-result-retention.utility';
import type {
  HighlightClipRow,
  HighlightClipTextUpdate,
  HighlightRemovableAsset,
} from '../types/highlight-clip-records.types';

/** A clip is reached only through a job its caller owns and is not deleting. */
@Injectable()
export class HighlightClipRepository {
  constructor(private readonly prisma: PrismaService) {}

  async ownsJob(userId: string, jobId: string): Promise<boolean> {
    const count = (
      await this.prisma.orm.public.HighlightJob.where({ id: jobId, userId })
        .where((job) => job.status.neq(HighlightJobStatus.DELETING))
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return count > 0;
  }

  async listForJob(userId: string, jobId: string): Promise<HighlightClipRow[]> {
    return this.clipRows(
      this.prisma.orm.public.HighlightClip.where({ jobId })
        .where((clip) =>
          and(
            clip.status.neq(HighlightClipStatus.DELETED),
            clip.job.some((job) =>
              and(job.userId.eq(userId), job.status.neq(HighlightJobStatus.DELETING)),
            ),
          ),
        )
        .orderBy((clip) => clip.rank.asc()),
    );
  }

  async findOwned(userId: string, clipId: string): Promise<HighlightClipRow | null> {
    const [row] = await this.clipRows(
      this.prisma.orm.public.HighlightClip.where({ id: clipId })
        .where((clip) =>
          clip.job.some((job) =>
            and(job.userId.eq(userId), job.status.neq(HighlightJobStatus.DELETING)),
          ),
        )
        .limit(1),
    );
    return row ?? null;
  }

  listPublications(userId: string, jobId: string): Promise<HighlightPublicationRow[]> {
    return highlightPublicationRows(
      this.prisma.orm.public.HighlightPublication.where({ userId, jobId }).orderBy((publication) =>
        publication.createdAt.asc(),
      ),
    );
  }

  /** Optimistic: false when the version moved on, or the clip is gone or not the caller's. */
  async updateText(update: HighlightClipTextUpdate): Promise<boolean> {
    const live = highlightLiveResultsCondition(new Date());
    const result = await this.prisma.orm.public.HighlightClip.where({
      id: update.clipId,
      copyVersion: update.copyVersion,
    })
      .where((clip) =>
        and(
          clip.status.neq(HighlightClipStatus.DELETED),
          // The deadline is part of the write: an edit that raced it changes nothing.
          clip.job.some((job) =>
            and(
              job.userId.eq(update.userId),
              job.status.neq(HighlightJobStatus.DELETING),
              live(job),
            ),
          ),
        ),
      )
      .updateAndCount((clip, { fns }) => ({
        ...update.change,
        editedByUser: true,
        copyVersion: fns.add(clip.copyVersion, 1),
      }));
    return result === 1;
  }

  /**
   * Marks the clip and its renditions DELETED, wipes its text and makes its files due at once (the
   * retention sweeper removes any this request cannot). The row stays: rank is unique and money
   * rows point at its renditions.
   */
  markDeleted(clip: HighlightClipRow, at: Date): Promise<HighlightRemovableAsset[]> {
    const assetIds = clip.renditions.flatMap((rendition) =>
      [rendition.videoAssetId, rendition.thumbnailAssetId, rendition.captionsAssetId].filter(
        (id): id is string => id !== null,
      ),
    );
    return this.prisma.transaction(async (tx) => {
      requireRow(
        await tx.orm.public.HighlightClip.where({ id: clip.id }).updateFirst({
          status: HighlightClipStatus.DELETED,
          title: '',
          description: '',
          tags: '',
          explanation: this.emptyJson(),
          captions: this.emptyJson(),
        }),
        'HighlightClip',
      );
      await tx.orm.public.HighlightRendition.where({ clipId: clip.id }).updateAndCount({
        status: HighlightRenditionStatus.DELETED,
      });
      const assets = tx.orm.public.HighlightAsset.where({
        jobId: clip.jobId,
        deletedAt: null,
      }).where((asset) => asset.id.in(assetIds));
      await assets.updateAndCount({ expiresAt: at });
      return assets.select('id', 'relativePath').all();
    });
  }

  async markAssetRemoved(assetId: string, at: Date): Promise<void> {
    await this.prisma.orm.public.HighlightAsset.where({ id: assetId }).updateAndCount({
      deletedAt: at,
    });
  }

  /** Runs a narrowed clip query with everything a clip view needs. */
  private async clipRows(clips: PrismaModels['HighlightClip']): Promise<HighlightClipRow[]> {
    const rows = await clips
      .include('renditions', (renditions) =>
        renditions
          .where((rendition) => rendition.status.neq(HighlightRenditionStatus.DELETED))
          .orderBy([
            (rendition) => rendition.aspect.asc(),
            (rendition) => rendition.renderVersion.desc(),
          ]),
      )
      // The newest re-cut: the view says whether it is still being made, or why it failed.
      .include('edits', (edits) => edits.orderBy((edit) => edit.createdAt.desc()).limit(1))
      .include('candidate', (candidate) =>
        candidate
          .select('finalScore')
          .include('votes', (votes) => votes.orderBy((vote) => vote.modelPosition.asc())),
      )
      .include('job', (job) =>
        job
          .select('clipsExpireAt', 'resultsWipedAt', 'status', 'durationMs', 'sourceExpiresAt')
          .include('models', (models) => models.orderBy((model) => model.position.asc())),
      )
      .all();
    return rows.map((row) => withRelation(withRelation(row, 'candidate'), 'job'));
  }

  private emptyJson(): Record<string, never> {
    return {};
  }
}
