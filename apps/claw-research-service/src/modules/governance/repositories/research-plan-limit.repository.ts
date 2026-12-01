import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { Prisma, ResearchPlanLimit } from '../../../generated/prisma';

@Injectable()
export class ResearchPlanLimitRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<ResearchPlanLimit[]> {
    return this.prisma.researchPlanLimit.findMany({ orderBy: { planSlug: 'asc' } });
  }

  async createMissing(rows: Prisma.ResearchPlanLimitCreateManyInput[]): Promise<number> {
    const created = await this.prisma.researchPlanLimit.createMany({
      data: rows,
      skipDuplicates: true,
    });
    return created.count;
  }

  async upsert(data: Prisma.ResearchPlanLimitCreateInput): Promise<ResearchPlanLimit> {
    return this.prisma.researchPlanLimit.upsert({
      where: { planSlug: data.planSlug },
      create: data,
      update: data,
    });
  }

  async remove(planSlug: string): Promise<number> {
    const removed = await this.prisma.researchPlanLimit.deleteMany({ where: { planSlug } });
    return removed.count;
  }
}
