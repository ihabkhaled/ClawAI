import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { FileWatchEventCreateInput } from '../../../generated/prisma';
import type { ListEventsQuery, PaginatedFileEvents } from '../types/agent.types';

@Injectable()
export class AgentEventRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createMany(data: FileWatchEventCreateInput[]): Promise<number> {
    const result = await this.prisma.orm.public.FileWatchEvent.createAndCount(data, {
      onConflict: 'skip',
    });
    return result;
  }

  async findAllByUser(userId: string, query: ListEventsQuery): Promise<PaginatedFileEvents> {
    const skip = (query.page - 1) * query.pageSize;
    const [data, total] = await this.prisma.transaction(async (tx) => {
      const matching = tx.orm.public.FileWatchEvent.where({ userId }).with(
        optionalFilters({ sessionId: query.sessionId }),
      );
      const rows = await matching
        .orderBy((event) => event.createdAt.desc())
        .offset(skip)
        .limit(query.pageSize)
        .all();
      const count = await matching.aggregate((agg) => ({ total: agg.count() }));
      return [rows, count.total] as const;
    });
    return { data, total, page: query.page, pageSize: query.pageSize };
  }
}
