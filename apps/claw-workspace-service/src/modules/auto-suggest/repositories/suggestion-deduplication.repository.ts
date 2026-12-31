import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

@Injectable()
export class SuggestionDeduplicationRepository {
  constructor(private readonly prisma: PrismaService) {}

  async exists(userId: string, sourceObjectId: string, actionKind: string): Promise<boolean> {
    const found = await this.prisma.orm.public.SuggestionDeduplication.where({
      userId,
      sourceObjectId,
      actionKind,
    })
      .where((deduplication) => deduplication.expiresAt.gt(new Date()))
      .select('id')
      .first();
    return found !== null;
  }

  async record(
    userId: string,
    sourceObjectId: string,
    actionKind: string,
    jobType: string,
    ttlDays: number,
  ): Promise<void> {
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
    await this.prisma.orm.public.SuggestionDeduplication.upsert({
      create: { userId, sourceObjectId, actionKind, jobType, expiresAt },
      update: { jobType, expiresAt, suggestedAt: new Date() },
      conflictOn: ['userId', 'sourceObjectId', 'actionKind'],
    });
  }

  async sweepExpired(now: Date, limit: number): Promise<number> {
    const result = await this.prisma.orm.public.SuggestionDeduplication.where((deduplication) =>
      deduplication.expiresAt.lt(now),
    ).deleteAndCount();
    return Math.min(result, limit);
  }
}
