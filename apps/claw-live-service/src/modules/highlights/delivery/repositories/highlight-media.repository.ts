import { HighlightRenditionAspect } from '@claw/shared-types';
import { Injectable } from '@nestjs/common';

import {
  HighlightClipStatus,
  HighlightJobStatus,
  HighlightRenditionStatus,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { highlightLiveResultsWhere } from '../../contracts/utilities/highlight-result-retention.utility';
import { HIGHLIGHT_MEDIA_GONE_CLIP_STATUSES } from '../constants/highlight-delivery.constants';
import type { HighlightMediaAsset, HighlightMediaClip } from '../types/highlight-delivery.types';

/**
 * What a download may read. A clip is reached only through a job its caller owns, is not deleting
 * and whose results are still live (ADR-249); only READY renditions and files not deleted or due
 * count.
 */
@Injectable()
export class HighlightMediaRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findLiveClip(
    userId: string,
    clipId: string,
    now: Date,
  ): Promise<HighlightMediaClip | null> {
    const clip = await this.prisma.highlightClip.findFirst({
      where: {
        id: clipId,
        status: { notIn: [...HIGHLIGHT_MEDIA_GONE_CLIP_STATUSES] },
        job: {
          userId,
          status: { not: HighlightJobStatus.DELETING },
          ...highlightLiveResultsWhere(now),
        },
      },
      select: {
        id: true,
        jobId: true,
        rank: true,
        title: true,
        job: { select: { clipsExpireAt: true } },
        renditions: {
          where: { status: HighlightRenditionStatus.READY },
          orderBy: { renderVersion: 'desc' },
          select: {
            aspect: true,
            renderVersion: true,
            videoAssetId: true,
            thumbnailAssetId: true,
            captionsAssetId: true,
          },
        },
      },
    });
    if (clip === null) return null;
    const { job, ...found } = clip;
    return {
      ...found,
      availableUntil: job.clipsExpireAt,
      renditions: clip.renditions.flatMap((rendition) => {
        const aspect = toEnumMember(HighlightRenditionAspect, rendition.aspect);
        return aspect === null ? [] : [{ ...rendition, aspect }];
      }),
    };
  }

  /**
   * Whether this is the caller's own clip of a job whose download time is over, so the answer can
   * say so. Another user's clip and a deleted one stay unknown.
   */
  async isOwnedExpiredClip(userId: string, clipId: string, now: Date): Promise<boolean> {
    const count = await this.prisma.highlightClip.count({
      where: {
        id: clipId,
        status: { not: HighlightClipStatus.DELETED },
        job: {
          userId,
          status: { not: HighlightJobStatus.DELETING },
          OR: [{ resultsWipedAt: { not: null } }, { clipsExpireAt: { lte: now } }],
        },
      },
    });
    return count > 0;
  }

  findLiveAsset(jobId: string, assetId: string, now: Date): Promise<HighlightMediaAsset | null> {
    return this.prisma.highlightAsset.findFirst({
      where: {
        id: assetId,
        jobId,
        deletedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      select: { kind: true, relativePath: true, bytes: true, sha256: true, createdAt: true },
    });
  }
}
