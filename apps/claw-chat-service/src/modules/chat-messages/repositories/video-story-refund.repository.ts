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

  /**
   * Puts one refund on record unless the user already had `limit` of them since `since`. The count and the write
   * run under one lock per user, so chats and server copies asking at the same moment cannot all get a place.
   */
  claim(
    record: VideoStoryRefundRecord,
    since: Date,
    limit: number,
  ): Promise<VideoStoryRefundClaim> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`video-refund:${record.userId}`}, 0))`;
      const known = await tx.videoStoryRefund.findUnique({
        where: { id: record.id },
        select: { id: true },
      });
      if (known !== null) return 'known';
      const had = await tx.videoStoryRefund.count({
        where: { userId: record.userId, createdAt: { gte: since } },
      });
      if (had >= limit) return 'over';
      await tx.videoStoryRefund.create({ data: record });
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
