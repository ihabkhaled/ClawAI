import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { DEEP_JOB_CONFIG_ID } from '../constants/deep-research.constants';
import { timeParam } from '../utilities/deep-sql.utility';
import type {
  ResearchJobConfig,
  ResearchJobConfigCreateInput,
  ResearchJobPlanLimit,
  ResearchJobPlanLimitCreateInput,
} from '../../../generated/prisma';

/** The singleton job settings and the per-plan job rows. */
@Injectable()
export class ResearchJobSettingsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findConfig(): Promise<ResearchJobConfig | null> {
    return this.prisma.orm.public.ResearchJobConfig.where({ id: DEEP_JOB_CONFIG_ID }).first();
  }

  async upsertConfig(data: Omit<ResearchJobConfigCreateInput, 'id'>): Promise<ResearchJobConfig> {
    return this.prisma.orm.public.ResearchJobConfig.upsert({
      create: { id: DEEP_JOB_CONFIG_ID, ...data },
      update: data,
      conflictOn: ['id'],
    });
  }

  /**
   * The job worker reports itself alive. Raw on purpose: an upsert would move `updatedAt`, which the admin screen shows
   * as the time the settings last changed. Creates the row (every other column at its default, so still off) when none exists.
   */
  async markWorkerSeen(at: Date): Promise<void> {
    await this.prisma.execute(
      this.prisma.raw.sql`
        INSERT INTO research_job_configs (id, "workerSeenAt", "updatedAt")
        VALUES (${DEEP_JOB_CONFIG_ID}, ${timeParam(at)}, ${timeParam(at)})
        ON CONFLICT (id) DO UPDATE SET "workerSeenAt" = EXCLUDED."workerSeenAt"`
        .affectedCount()
        .build(),
    );
  }

  async listPlans(): Promise<ResearchJobPlanLimit[]> {
    return this.prisma.orm.public.ResearchJobPlanLimit.orderBy((limit) =>
      limit.planSlug.asc(),
    ).all();
  }

  async upsertPlan(data: ResearchJobPlanLimitCreateInput): Promise<ResearchJobPlanLimit> {
    return this.prisma.orm.public.ResearchJobPlanLimit.upsert({
      create: data,
      update: data,
      conflictOn: ['planSlug'],
    });
  }

  async removePlan(planSlug: string): Promise<void> {
    await this.prisma.orm.public.ResearchJobPlanLimit.where({ planSlug }).deleteAndCount();
  }
}
