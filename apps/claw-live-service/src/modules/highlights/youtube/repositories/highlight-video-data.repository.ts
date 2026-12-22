import { Injectable } from '@nestjs/common';

import {
  HighlightPublicationStatus,
  HighlightVisibility,
  HighlightYoutubeAccountStatus,
  type Prisma,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { HighlightStoredVideo } from '../types/highlight-video-data.types';

/**
 * What YouTube told us about uploaded videos: the id and the visibility it reports. A row with no
 * recorded check ages from its own creation. Deleting the id keeps the upload row, with
 * `videoIdRemovedAt` as the record that YouTube once had the video.
 */
@Injectable()
export class HighlightVideoDataRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Stored ids due for a check, on channels that can still be asked. Processing has its own poll. */
  listRefreshDue(checkedBefore: Date, take: number): Promise<HighlightStoredVideo[]> {
    return this.prisma.highlightPublication.findMany({
      where: {
        ...this.olderThan(checkedBefore),
        status: { not: HighlightPublicationStatus.PROCESSING },
        account: { status: HighlightYoutubeAccountStatus.ACTIVE },
      },
      orderBy: { videoCheckedAt: 'asc' },
      take,
      select: { id: true, accountId: true, videoId: true, publishAt: true, visibility: true },
    });
  }

  /** YouTube still lists the video. `visibility` is what it reports now, null when unreadable. */
  async recordSeen(id: string, visibility: HighlightVisibility | null, at: Date): Promise<void> {
    await this.prisma.highlightPublication.updateMany({
      where: { id, videoId: { not: null } },
      data: { videoCheckedAt: at, ...(visibility === null ? {} : { visibility }) },
    });
  }

  async forget(id: string, at: Date): Promise<void> {
    await this.prisma.highlightPublication.updateMany({
      where: { id, videoId: { not: null } },
      data: this.forgotten(at),
    });
  }

  /** Every id nobody could confirm since `checkedBefore`, whatever the upload's status. */
  async forgetOlderThan(checkedBefore: Date, at: Date): Promise<number> {
    const removed = await this.prisma.highlightPublication.updateMany({
      where: this.olderThan(checkedBefore),
      data: this.forgotten(at),
    });
    return removed.count;
  }

  private olderThan(checkedBefore: Date): Prisma.HighlightPublicationWhereInput {
    return {
      videoId: { not: null },
      OR: [
        { videoCheckedAt: { lt: checkedBefore } },
        { videoCheckedAt: null, createdAt: { lt: checkedBefore } },
      ],
    };
  }

  /** The visibility YouTube reported goes with the id: the column falls back to the closed value. */
  private forgotten(at: Date): Prisma.HighlightPublicationUpdateManyMutationInput {
    return {
      videoId: null,
      videoCheckedAt: null,
      videoIdRemovedAt: at,
      visibility: HighlightVisibility.PRIVATE,
    };
  }
}
