import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  ActivityMemoryEntry,
  ActivityMemoryEntryCreateInput,
} from '../../../generated/prisma';

@Injectable()
export class ActivityMemoryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: ActivityMemoryEntryCreateInput): Promise<ActivityMemoryEntry> {
    return this.prisma.orm.public.ActivityMemoryEntry.create(data);
  }

  async listForUser(
    userId: string,
    page: number,
    pageSize: number,
    kind?: string,
  ): Promise<{ data: ActivityMemoryEntry[]; total: number }> {
    const matching = this.prisma.orm.public.ActivityMemoryEntry.where({ userId }).with(
      optionalFilters({ kind }),
    );
    const [data, count] = await Promise.all([
      matching
        .orderBy((entry) => entry.occurredAt.desc())
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .all(),
      matching.aggregate((agg) => ({ total: agg.count() })),
    ]);
    return { data, total: count.total };
  }
}
