import { Injectable } from '@nestjs/common';

import { withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { FetchJob, Prisma } from '../../../generated/prisma';

@Injectable()
export class FetchJobRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: Prisma.FetchJobCreateInput): Promise<FetchJob> {
    return this.prisma.fetchJob.create({ data: withoutNulDeep(data) });
  }

  async update(id: string, data: Prisma.FetchJobUpdateInput): Promise<FetchJob> {
    return this.prisma.fetchJob.update({ where: { id }, data: withoutNulDeep(data) });
  }

  async findById(id: string, userId: string): Promise<FetchJob | null> {
    return this.prisma.fetchJob.findFirst({ where: { id, userId } });
  }

  /** The job list: never the fetched page text (32k characters each); one job carries its own. */
  async listByUser(userId: string, limit: number): Promise<Omit<FetchJob, 'content'>[]> {
    return this.prisma.fetchJob.findMany({
      where: { userId },
      orderBy: { startedAt: 'desc' },
      take: limit,
      omit: { content: true },
    });
  }

  /** One bounded step of the retention sweep: up to `limit` records that started before `cutoff`. Returns how many went. */
  async deleteStartedBeforeBatch(cutoff: Date, limit: number): Promise<number> {
    const rows = await this.prisma.fetchJob.findMany({
      where: { startedAt: { lt: cutoff } },
      select: { id: true },
      orderBy: { startedAt: 'asc' },
      take: limit,
    });
    if (rows.length === 0) {
      return 0;
    }
    const result = await this.prisma.fetchJob.deleteMany({
      where: { id: { in: rows.map((row) => row.id) } },
    });
    return result.count;
  }
}
