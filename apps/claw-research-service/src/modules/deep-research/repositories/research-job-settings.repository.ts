import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { DEEP_JOB_CONFIG_ID } from '../constants/deep-research.constants';
import type { Prisma, ResearchJobConfig, ResearchJobPlanLimit } from '../../../generated/prisma';

/** The singleton job settings and the per-plan job rows. */
@Injectable()
export class ResearchJobSettingsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findConfig(): Promise<ResearchJobConfig | null> {
    return this.prisma.researchJobConfig.findUnique({ where: { id: DEEP_JOB_CONFIG_ID } });
  }

  async upsertConfig(
    data: Omit<Prisma.ResearchJobConfigCreateInput, 'id'>,
  ): Promise<ResearchJobConfig> {
    return this.prisma.researchJobConfig.upsert({
      where: { id: DEEP_JOB_CONFIG_ID },
      create: { id: DEEP_JOB_CONFIG_ID, ...data },
      update: data,
    });
  }

  async listPlans(): Promise<ResearchJobPlanLimit[]> {
    return this.prisma.researchJobPlanLimit.findMany({ orderBy: { planSlug: 'asc' } });
  }

  async upsertPlan(data: Prisma.ResearchJobPlanLimitCreateInput): Promise<ResearchJobPlanLimit> {
    return this.prisma.researchJobPlanLimit.upsert({
      where: { planSlug: data.planSlug },
      create: data,
      update: data,
    });
  }

  async removePlan(planSlug: string): Promise<void> {
    await this.prisma.researchJobPlanLimit.deleteMany({ where: { planSlug } });
  }
}
