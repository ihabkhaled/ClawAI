import { Injectable } from '@nestjs/common';

import type { HighlightPublicationRow } from '../../shared/types/highlight-publication-row.types';
import { HIGHLIGHT_PUBLICATION_INCLUDE } from '../../shared/constants/highlight-publication.constants';
import {
  HighlightClipStatus,
  HighlightJobStatus,
  HighlightRenditionStatus,
  type Prisma,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { highlightLiveResultsWhere } from '../../contracts/utilities/highlight-result-retention.utility';
import { HIGHLIGHT_CLIP_INCLUDE } from '../constants/highlight-clip.constants';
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
    const count = await this.prisma.highlightJob.count({
      where: { id: jobId, userId, status: { not: HighlightJobStatus.DELETING } },
    });
    return count > 0;
  }

  listForJob(userId: string, jobId: string): Promise<HighlightClipRow[]> {
    return this.prisma.highlightClip.findMany({
      where: { jobId, status: { not: HighlightClipStatus.DELETED }, job: this.ownedJob(userId) },
      orderBy: { rank: 'asc' },
      include: HIGHLIGHT_CLIP_INCLUDE,
    });
  }

  findOwned(userId: string, clipId: string): Promise<HighlightClipRow | null> {
    return this.prisma.highlightClip.findFirst({
      where: { id: clipId, job: this.ownedJob(userId) },
      include: HIGHLIGHT_CLIP_INCLUDE,
    });
  }

  listPublications(userId: string, jobId: string): Promise<HighlightPublicationRow[]> {
    return this.prisma.highlightPublication.findMany({
      where: { userId, jobId },
      orderBy: { createdAt: 'asc' },
      include: HIGHLIGHT_PUBLICATION_INCLUDE,
    });
  }

  /** Optimistic: false when the version moved on, or the clip is gone or not the caller's. */
  async updateText(update: HighlightClipTextUpdate): Promise<boolean> {
    const result = await this.prisma.highlightClip.updateMany({
      where: {
        id: update.clipId,
        copyVersion: update.copyVersion,
        status: { not: HighlightClipStatus.DELETED },
        // The deadline is part of the write: an edit that raced it changes nothing.
        job: { ...this.ownedJob(update.userId), ...highlightLiveResultsWhere(new Date()) },
      },
      data: { ...update.change, editedByUser: true, copyVersion: { increment: 1 } },
    });
    return result.count === 1;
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
    return this.prisma.$transaction(async (tx) => {
      await tx.highlightClip.update({
        where: { id: clip.id },
        data: {
          status: HighlightClipStatus.DELETED,
          title: '',
          description: '',
          tags: '',
          explanation: this.emptyJson(),
          captions: this.emptyJson(),
        },
      });
      await tx.highlightRendition.updateMany({
        where: { clipId: clip.id },
        data: { status: HighlightRenditionStatus.DELETED },
      });
      const assets = { id: { in: assetIds }, jobId: clip.jobId, deletedAt: null };
      await tx.highlightAsset.updateMany({ where: assets, data: { expiresAt: at } });
      return tx.highlightAsset.findMany({
        where: assets,
        select: { id: true, relativePath: true },
      });
    });
  }

  async markAssetRemoved(assetId: string, at: Date): Promise<void> {
    await this.prisma.highlightAsset.updateMany({
      where: { id: assetId },
      data: { deletedAt: at },
    });
  }

  private ownedJob(userId: string): Prisma.HighlightJobWhereInput {
    return { userId, status: { not: HighlightJobStatus.DELETING } };
  }

  private emptyJson(): Prisma.InputJsonValue {
    return {};
  }
}
