import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { HighlightClipStatus, HighlightRenditionStatus } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  HIGHLIGHT_PENDING_PUBLICATION_STATUSES,
  HIGHLIGHT_RETRYABLE_STATUSES,
} from '../../youtube/constants/highlight-youtube-upload.constants';
import {
  HIGHLIGHT_TIKTOK_LIVE_RENDITION_STATUSES,
  HIGHLIGHT_TIKTOK_RENDITION_FILE_COLUMNS,
} from '../constants/highlight-tiktok.constants';
import { highlightTiktokRenditionFileIds } from '../utilities/highlight-tiktok-rendition-files.utility';

/** The files of the one rendition that is on TikTok: what is deleted right after it is posted. */
@Injectable()
export class HighlightTiktokClipFileRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * True while YouTube may still be sent this rendition: an upload that waits or runs, or a failed
   * or unknown one the user can retry because YouTube never received the video.
   */
  async uploadNeeds(renditionId: string): Promise<boolean> {
    const count = (
      await this.prisma.orm.public.HighlightPublication.where({ renditionId })
        .where((publication) =>
          or(
            publication.status.in([...HIGHLIGHT_PENDING_PUBLICATION_STATUSES]),
            and(
              publication.status.in([...HIGHLIGHT_RETRYABLE_STATUSES]),
              publication.videoId.isNull(),
              publication.videoIdRemovedAt.isNull(),
            ),
          ),
        )
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return count > 0;
  }

  /**
   * The files of the rendition that was posted and that no other rendition uses. None when it was
   * rendered again since: those bytes are not what TikTok got.
   */
  async postedFiles(
    clipId: string,
    renditionId: string,
    videoAssetId: string,
  ): Promise<{ id: string; relativePath: string }[]> {
    const posted = await this.prisma.orm.public.HighlightRendition.where({
      id: renditionId,
      videoAssetId,
    })
      .select(...HIGHLIGHT_TIKTOK_RENDITION_FILE_COLUMNS)
      .first();
    if (posted === null) return [];
    const others = await this.prisma.orm.public.HighlightRendition.where({ clipId })
      .where((rendition) => rendition.id.neq(renditionId))
      .select(...HIGHLIGHT_TIKTOK_RENDITION_FILE_COLUMNS)
      .all();
    const shared = new Set(others.flatMap(highlightTiktokRenditionFileIds));
    return this.prisma.orm.public.HighlightAsset.where({ deletedAt: null })
      .where((asset) =>
        asset.id.in(highlightTiktokRenditionFileIds(posted).filter((id) => !shared.has(id))),
      )
      .select('id', 'relativePath')
      .all();
  }

  /**
   * The posted rendition's downloads are gone. The clip reads as expired only when it has no other
   * finished or coming file.
   */
  async markPosted(
    clipId: string,
    renditionId: string,
    assetIds: readonly string[],
    now: Date,
  ): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      await tx.orm.public.HighlightAsset.where((asset) =>
        asset.id.in([...assetIds]),
      ).updateAndCount({ deletedAt: now });
      await tx.orm.public.HighlightRendition.where({ id: renditionId }).updateAndCount({
        status: HighlightRenditionStatus.EXPIRED,
      });
    });
    if (
      (
        await this.prisma.orm.public.HighlightClipEdit.where({ activeKey: clipId }).aggregate(
          (agg) => ({ total: agg.count() }),
        )
      ).total > 0
    )
      return;
    await this.prisma.orm.public.HighlightClip.where({
      id: clipId,
      status: HighlightClipStatus.READY,
    })
      .where((clip) =>
        clip.renditions.none((rendition) =>
          rendition.status.in([...HIGHLIGHT_TIKTOK_LIVE_RENDITION_STATUSES]),
        ),
      )
      .updateAndCount({ status: HighlightClipStatus.EXPIRED });
  }
}
