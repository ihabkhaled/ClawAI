import { and, or } from '@prisma/orm-postgres/orm-client';
import { HighlightRenditionAspect } from '@claw/shared-types';
import { withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import {
  HighlightClipStatus,
  HighlightJobStatus,
  HighlightRenditionStatus,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { highlightLiveResultsCondition } from '../../contracts/utilities/highlight-result-retention.utility';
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
    const live = highlightLiveResultsCondition(now);
    const clip = await this.prisma.orm.public.HighlightClip.where({ id: clipId })
      .where((row) =>
        and(
          row.status.notIn([...HIGHLIGHT_MEDIA_GONE_CLIP_STATUSES]),
          row.job.some((job) =>
            and(job.userId.eq(userId), job.status.neq(HighlightJobStatus.DELETING), live(job)),
          ),
        ),
      )
      .select('id', 'jobId', 'rank', 'title')
      .include('job', (job) => job.select('clipsExpireAt'))
      .include('renditions', (renditions) =>
        renditions
          .where({ status: HighlightRenditionStatus.READY })
          .select('aspect', 'renderVersion', 'videoAssetId', 'thumbnailAssetId', 'captionsAssetId')
          .orderBy((rendition) => rendition.renderVersion.desc()),
      )
      .first();
    if (clip === null) return null;
    const { job, ...found } = withRelation(clip, 'job');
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
    const count = (
      await this.prisma.orm.public.HighlightClip.where({ id: clipId })
        .where((clip) =>
          and(
            clip.status.neq(HighlightClipStatus.DELETED),
            clip.job.some((job) =>
              and(
                job.userId.eq(userId),
                job.status.neq(HighlightJobStatus.DELETING),
                or(job.resultsWipedAt.isNotNull(), job.clipsExpireAt.lte(now)),
              ),
            ),
          ),
        )
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return count > 0;
  }

  findLiveAsset(jobId: string, assetId: string, now: Date): Promise<HighlightMediaAsset | null> {
    return this.prisma.orm.public.HighlightAsset.where({ id: assetId, jobId, deletedAt: null })
      .where((asset) => or(asset.expiresAt.isNull(), asset.expiresAt.gt(now)))
      .select('kind', 'relativePath', 'bytes', 'sha256', 'createdAt')
      .first();
  }
}
