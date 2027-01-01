import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { VideoStoryRefundState } from '../../../generated/prisma';
import { takeAdvisoryLock } from '../../../common/utilities/advisory-lock.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  VideoStoryRefundClaim,
  VideoStoryRefundRecord,
} from '../types/director-charges.types';

@Injectable()
export class VideoStoryRefundRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The intention to give a story back, written before its first paid call and updated with each next one. */
  async open(record: VideoStoryRefundRecord): Promise<void> {
    const { id, requestIds } = record;
    await this.prisma.orm.public.VideoStoryRefund.createAndCount([record], { onConflict: 'skip' });
    await this.prisma.orm.public.VideoStoryRefund.where({
      id,
      state: VideoStoryRefundState.OPEN,
    }).updateAndCount({ requestIds });
  }

  /** The story is kept: nothing is to be given back. */
  async drop(id: string): Promise<void> {
    await this.prisma.orm.public.VideoStoryRefund.where({
      id,
      state: VideoStoryRefundState.OPEN,
    }).deleteAndCount();
  }

  /** Intentions nobody settled: the process that wrote the story died. */
  async listAbandoned(before: Date, take: number): Promise<VideoStoryRefundRecord[]> {
    const rows = await this.prisma.orm.public.VideoStoryRefund.where({
      state: VideoStoryRefundState.OPEN,
    })
      .where((refund) => refund.createdAt.lt(before))
      .orderBy((refund) => refund.createdAt.asc())
      .limit(take)
      .all();
    return rows.map((row) => ({ ...row, requestIds: [...row.requestIds] }));
  }

  /**
   * Marks one story lost and due for refund, unless the user already had `limit` of them since `since`. The count
   * and the write run under one lock per user, so chats and server copies asking at the same moment cannot all get
   * a place.
   */
  claim(
    record: VideoStoryRefundRecord,
    since: Date,
    limit: number,
  ): Promise<VideoStoryRefundClaim> {
    const { id, userId, requestIds } = record;
    const state = VideoStoryRefundState.PENDING;
    return this.prisma.transaction(async (tx) => {
      await takeAdvisoryLock(tx, `video-refund:${userId}`);
      const known = await tx.orm.public.VideoStoryRefund.where({ id }).select('state').first();
      if (known !== null && known.state !== VideoStoryRefundState.OPEN) return 'known';
      const had = (
        await tx.orm.public.VideoStoryRefund.where({ userId })
          .where((refund) =>
            and(refund.createdAt.gte(since), refund.state.neq(VideoStoryRefundState.OPEN)),
          )
          .aggregate((agg) => ({ total: agg.count() }))
      ).total;
      if (had >= limit) {
        await tx.orm.public.VideoStoryRefund.where({
          id,
          state: VideoStoryRefundState.OPEN,
        }).deleteAndCount();
        return 'over';
      }
      await tx.orm.public.VideoStoryRefund.upsert({
        create: { ...record, state },
        update: { requestIds, state },
        conflictOn: ['id'],
      });
      return 'claimed';
    });
  }

  async listPending(take: number): Promise<VideoStoryRefundRecord[]> {
    const rows = await this.prisma.orm.public.VideoStoryRefund.where({
      state: VideoStoryRefundState.PENDING,
    })
      .orderBy((refund) => refund.createdAt.asc())
      .limit(take)
      .all();
    return rows.map((row) => ({ ...row, requestIds: [...row.requestIds] }));
  }

  async save(id: string, state: VideoStoryRefundState, attempts: number): Promise<void> {
    await this.prisma.orm.public.VideoStoryRefund.where({ id }).updateAndCount({ state, attempts });
  }
}
