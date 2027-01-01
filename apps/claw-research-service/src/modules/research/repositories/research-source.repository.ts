import { Injectable } from '@nestjs/common';

import { withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { ResearchSource, ResearchSourceCreateInput } from '../../../generated/prisma';

/** Evidence store rows (research engine B1). Pure data access. */
@Injectable()
export class ResearchSourceRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createMany(rows: ResearchSourceCreateInput[]): Promise<number> {
    const result = await this.prisma.orm.public.ResearchSource.createAndCount(withoutNulDeep(rows));
    return result;
  }

  /** One user's sources for one thread since `since`, newest first. */
  async findRecentByThread(
    userId: string,
    threadId: string,
    since: Date,
    take: number,
  ): Promise<ResearchSource[]> {
    return this.prisma.orm.public.ResearchSource.where({ userId, threadId })
      .where((source) => source.createdAt.gte(since))
      .orderBy((source) => source.createdAt.desc())
      .limit(take)
      .all();
  }

  /** One run's sources, scoped to its owner (citation verification, B5). */
  async findByRun(runId: string, userId: string, take: number): Promise<ResearchSource[]> {
    return this.prisma.orm.public.ResearchSource.where({ runId, userId }).limit(take).all();
  }

  async deleteOlderThan(cutoff: Date): Promise<number> {
    const result = await this.prisma.orm.public.ResearchSource.where((source) =>
      source.createdAt.lt(cutoff),
    ).deleteAndCount();
    return result;
  }
}
