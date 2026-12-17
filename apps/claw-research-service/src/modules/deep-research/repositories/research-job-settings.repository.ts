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

  /**
   * The job worker reports itself alive. Raw on purpose: an upsert would move `updatedAt`, which the admin screen shows
   * as the time the settings last changed. Creates the row (every other column at its default, so still off) when none exists.
   */
  async markWorkerSeen(at: Date): Promise<void> {
    await this.prisma.$executeRaw`
      INSERT INTO research_job_configs (id, "workerSeenAt", "updatedAt")
      VALUES (${DEEP_JOB_CONFIG_ID}, ${at}, ${at})
      ON CONFLICT (id) DO UPDATE SET "workerSeenAt" = EXCLUDED."workerSeenAt"`;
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
