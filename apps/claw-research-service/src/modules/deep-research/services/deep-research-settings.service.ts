import { Injectable, Logger } from '@nestjs/common';

import { utcDayStart, utcMonthStart } from '../../governance/utilities/spend-cost.utility';
import { DEEP_JOB_PLAN_DEFAULTS } from '../constants/deep-research.constants';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { ResearchJobSettingsRepository } from '../repositories/research-job-settings.repository';
import { toDeepPlan, toDeepSettings } from '../utilities/deep-job-view.utility';
import type { UpdateDeepSettingsDto, UpsertDeepPlanDto } from '../dto/deep-job-admin.dto';
import type { DeepJobAdminView, DeepJobPlan, DeepJobSettings } from '../types/deep-research.types';

/** The admin's background research settings (database, no env var). Off until switched on. */
@Injectable()
export class DeepResearchSettingsService {
  private readonly logger = new Logger(DeepResearchSettingsService.name);

  constructor(
    private readonly rows: ResearchJobSettingsRepository,
    private readonly jobs: ResearchJobRepository,
  ) {}

  /** Read each time: a switch-off must reach a running job at its next slice. */
  async current(): Promise<{ settings: DeepJobSettings; plans: DeepJobPlan[] }> {
    const [config, plans] = await Promise.all([this.rows.findConfig(), this.rows.listPlans()]);
    return { settings: toDeepSettings(config), plans: plans.map((plan) => toDeepPlan(plan)) };
  }

  async view(now: Date = new Date()): Promise<DeepJobAdminView> {
    const [state, usage] = await Promise.all([
      this.current(),
      this.jobs.adminUsage(utcDayStart(now), utcMonthStart(now)),
    ]);
    return { ...state, usage, planDefaults: { ...DEEP_JOB_PLAN_DEFAULTS } };
  }

  async update(dto: UpdateDeepSettingsDto, adminId: string): Promise<DeepJobAdminView> {
    const { platformMonthlyBudgetMicroUsd: budget, ...scalars } = dto;
    await this.rows.upsertConfig({
      ...scalars,
      ...(budget === undefined
        ? {}
        : { platformMonthlyBudgetMicroUsd: budget === null ? null : BigInt(budget) }),
      updatedBy: adminId,
    });
    this.logger.log(
      `research.deep settings updated by=${adminId} fields=${Object.keys(dto).sort().join(',')}`,
    );
    return this.view();
  }

  async savePlan(
    planSlug: string,
    dto: UpsertDeepPlanDto,
    adminId: string,
  ): Promise<DeepJobAdminView> {
    await this.rows.upsertPlan({
      ...dto,
      planSlug,
      maxCostMicroUsd: dto.maxCostMicroUsd === null ? null : BigInt(dto.maxCostMicroUsd),
      updatedBy: adminId,
    });
    this.logger.log(
      `research.deep plan saved by=${adminId} plan=${planSlug} monthlyJobs=${String(dto.monthlyJobs)}`,
    );
    return this.view();
  }

  async removePlan(planSlug: string, adminId: string): Promise<DeepJobAdminView> {
    await this.rows.removePlan(planSlug);
    this.logger.log(`research.deep plan removed by=${adminId} plan=${planSlug}`);
    return this.view();
  }
}
