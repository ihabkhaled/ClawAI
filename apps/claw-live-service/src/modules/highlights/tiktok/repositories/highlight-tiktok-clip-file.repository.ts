import { Injectable } from '@nestjs/common';

import { HighlightClipStatus, HighlightRenditionStatus } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  HIGHLIGHT_PENDING_PUBLICATION_STATUSES,
  HIGHLIGHT_RETRYABLE_STATUSES,
} from '../../youtube/constants/highlight-youtube-upload.constants';
import {
  HIGHLIGHT_TIKTOK_LIVE_RENDITION_STATUSES,
  HIGHLIGHT_TIKTOK_RENDITION_FILE_IDS,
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
    const count = await this.prisma.highlightPublication.count({
      where: {
        renditionId,
        OR: [
          { status: { in: [...HIGHLIGHT_PENDING_PUBLICATION_STATUSES] } },
          {
            status: { in: [...HIGHLIGHT_RETRYABLE_STATUSES] },
            videoId: null,
            videoIdRemovedAt: null,
          },
        ],
      },
    });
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
    const posted = await this.prisma.highlightRendition.findFirst({
      where: { id: renditionId, videoAssetId },
      select: HIGHLIGHT_TIKTOK_RENDITION_FILE_IDS,
    });
    if (posted === null) return [];
    const others = await this.prisma.highlightRendition.findMany({
      where: { clipId, id: { not: renditionId } },
      select: HIGHLIGHT_TIKTOK_RENDITION_FILE_IDS,
    });
    const shared = new Set(others.flatMap(highlightTiktokRenditionFileIds));
    return this.prisma.highlightAsset.findMany({
      where: {
        id: { in: highlightTiktokRenditionFileIds(posted).filter((id) => !shared.has(id)) },
        deletedAt: null,
      },
      select: { id: true, relativePath: true },
    });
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
    await this.prisma.$transaction([
      this.prisma.highlightAsset.updateMany({
        where: { id: { in: [...assetIds] } },
        data: { deletedAt: now },
      }),
      this.prisma.highlightRendition.updateMany({
        where: { id: renditionId },
        data: { status: HighlightRenditionStatus.EXPIRED },
      }),
    ]);
    if ((await this.prisma.highlightClipEdit.count({ where: { activeKey: clipId } })) > 0) return;
    await this.prisma.highlightClip.updateMany({
      where: {
        id: clipId,
        status: HighlightClipStatus.READY,
        renditions: { none: { status: { in: [...HIGHLIGHT_TIKTOK_LIVE_RENDITION_STATUSES] } } },
      },
      data: { status: HighlightClipStatus.EXPIRED },
    });
  }
}
