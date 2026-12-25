import { Injectable } from '@nestjs/common';

import { VideoStoryRefundState } from '../../../generated/prisma';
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
    await this.prisma.videoStoryRefund.createMany({ data: [record], skipDuplicates: true });
    await this.prisma.videoStoryRefund.updateMany({
      where: { id, state: VideoStoryRefundState.OPEN },
      data: { requestIds },
    });
  }

  /** The story is kept: nothing is to be given back. */
  async drop(id: string): Promise<void> {
    await this.prisma.videoStoryRefund.deleteMany({
      where: { id, state: VideoStoryRefundState.OPEN },
    });
  }

  /** Intentions nobody settled: the process that wrote the story died. */
  listAbandoned(before: Date, take: number): Promise<VideoStoryRefundRecord[]> {
    return this.prisma.videoStoryRefund.findMany({
      where: { state: VideoStoryRefundState.OPEN, createdAt: { lt: before } },
      orderBy: { createdAt: 'asc' },
      take,
    });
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
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`video-refund:${userId}`}, 0))`;
      const known = await tx.videoStoryRefund.findUnique({
        where: { id },
        select: { state: true },
      });
      if (known !== null && known.state !== VideoStoryRefundState.OPEN) return 'known';
      const had = await tx.videoStoryRefund.count({
        where: { userId, createdAt: { gte: since }, state: { not: VideoStoryRefundState.OPEN } },
      });
      if (had >= limit) {
        await tx.videoStoryRefund.deleteMany({
          where: { id, state: VideoStoryRefundState.OPEN },
        });
        return 'over';
      }
      await tx.videoStoryRefund.upsert({
        where: { id },
        create: { ...record, state },
        update: { requestIds, state },
      });
      return 'claimed';
    });
  }

  listPending(take: number): Promise<VideoStoryRefundRecord[]> {
    return this.prisma.videoStoryRefund.findMany({
      where: { state: VideoStoryRefundState.PENDING },
      orderBy: { createdAt: 'asc' },
      take,
    });
  }

  async save(id: string, state: VideoStoryRefundState, attempts: number): Promise<void> {
    await this.prisma.videoStoryRefund.updateMany({ where: { id }, data: { state, attempts } });
  }
}
