import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { ResearchPlanLimit, ResearchPlanLimitCreateInput } from '../../../generated/prisma';

@Injectable()
export class ResearchPlanLimitRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<ResearchPlanLimit[]> {
    return this.prisma.orm.public.ResearchPlanLimit.orderBy((limit) => limit.planSlug.asc()).all();
  }

  async createMissing(rows: ResearchPlanLimitCreateInput[]): Promise<number> {
    const created = await this.prisma.orm.public.ResearchPlanLimit.createAndCount(rows, {
      onConflict: 'skip',
    });
    return created;
  }

  async upsert(data: ResearchPlanLimitCreateInput): Promise<ResearchPlanLimit> {
    return this.prisma.orm.public.ResearchPlanLimit.upsert({
      create: data,
      update: data,
      conflictOn: ['planSlug'],
    });
  }

  async remove(planSlug: string): Promise<number> {
    const removed = await this.prisma.orm.public.ResearchPlanLimit.where({
      planSlug,
    }).deleteAndCount();
    return removed;
  }
}
