import { and, type ModelAccessor, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import {
  type Contract,
  HighlightPublicationStatus,
  type HighlightPublicationUpdateInput,
  HighlightVisibility,
  HighlightYoutubeAccountStatus,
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
    const olderThan = this.olderThan(checkedBefore);
    const rows = this.prisma.orm.public.HighlightPublication.where((publication) =>
      and(
        olderThan(publication),
        publication.status.neq(HighlightPublicationStatus.PROCESSING),
        publication.account.some({ status: HighlightYoutubeAccountStatus.ACTIVE }),
      ),
    )
      .orderBy((publication) => publication.videoCheckedAt.asc())
      .limit(take)
      .select('id', 'accountId', 'videoId', 'publishAt', 'visibility')
      .all();
    return Promise.resolve(rows);
  }

  /** YouTube still lists the video. `visibility` is what it reports now, null when unreadable. */
  async recordSeen(id: string, visibility: HighlightVisibility | null, at: Date): Promise<void> {
    await this.prisma.orm.public.HighlightPublication.where({ id })
      .where((publication) => publication.videoId.isNotNull())
      .updateAndCount({ videoCheckedAt: at, ...(visibility === null ? {} : { visibility }) });
  }

  async forget(id: string, at: Date): Promise<void> {
    await this.prisma.orm.public.HighlightPublication.where({ id })
      .where((publication) => publication.videoId.isNotNull())
      .updateAndCount(this.forgotten(at));
  }

  /** Every id nobody could confirm since `checkedBefore`, whatever the upload's status. */
  forgetOlderThan(checkedBefore: Date, at: Date): Promise<number> {
    return this.prisma.orm.public.HighlightPublication.where(
      this.olderThan(checkedBefore),
    ).updateAndCount(this.forgotten(at));
  }

  private olderThan(checkedBefore: Date) {
    return (publication: ModelAccessor<Contract, 'HighlightPublication'>) =>
      and(
        publication.videoId.isNotNull(),
        or(
          publication.videoCheckedAt.lt(checkedBefore),
          and(publication.videoCheckedAt.isNull(), publication.createdAt.lt(checkedBefore)),
        ),
      );
  }

  /** The visibility YouTube reported goes with the id: the column falls back to the closed value. */
  private forgotten(at: Date): HighlightPublicationUpdateInput {
    return {
      videoId: null,
      videoCheckedAt: null,
      videoIdRemovedAt: at,
      visibility: HighlightVisibility.PRIVATE,
    };
  }
}
