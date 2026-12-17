import { Injectable, Logger } from '@nestjs/common';

import { utcDayStart, utcMonthStart } from '../../governance/utilities/spend-cost.utility';
import { RESEARCH_WORKER_HEARTBEAT_MS } from '../../../common/constants/research-worker.constants';
import {
  DEEP_JOB_PLAN_DEFAULTS,
  WORKER_BEATS_TOLERATED,
} from '../constants/deep-research.constants';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { ResearchJobSettingsRepository } from '../repositories/research-job-settings.repository';
import {
  availabilityOf,
  flagsOf,
  workerAliveOf,
} from '../utilities/deep-research-availability.utility';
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

  /** The job worker says it is alive (every heartbeat). Never throws: a failed write must not stop the worker. */
  async markWorkerSeen(now: Date = new Date()): Promise<void> {
    try {
      await this.rows.markWorkerSeen(now);
    } catch (error) {
      this.logger.warn(
        `research.deep worker beat not stored: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  async view(now: Date = new Date()): Promise<DeepJobAdminView> {
    const [config, plans, usage] = await Promise.all([
      this.rows.findConfig(),
      this.rows.listPlans(),
      this.jobs.adminUsage(utcDayStart(now), utcMonthStart(now)),
    ]);
    const settings = toDeepSettings(config);
    const seenAt = config?.workerSeenAt ?? null;
    return {
      settings,
      availability: availabilityOf(settings),
      worker: {
        seenAt: seenAt?.toISOString() ?? null,
        alive: workerAliveOf(seenAt, now, RESEARCH_WORKER_HEARTBEAT_MS * WORKER_BEATS_TOLERATED),
      },
      plans: plans.map((plan) => toDeepPlan(plan)),
      usage,
      planDefaults: { ...DEEP_JOB_PLAN_DEFAULTS },
    };
  }

  async update(dto: UpdateDeepSettingsDto, adminId: string): Promise<DeepJobAdminView> {
    const { platformMonthlyBudgetMicroUsd: budget, availability, ...scalars } = dto;
    // `availability` wins over the old `enabled`; `enabled` alone still means Everyone (true) or Off (false).
    let flags: Partial<{ enabled: boolean; adminPreview: boolean }> = {};
    if (availability !== undefined) {
      flags = flagsOf(availability);
    } else if (scalars.enabled !== undefined) {
      flags = { enabled: scalars.enabled, adminPreview: false };
    }
    await this.rows.upsertConfig({
      ...scalars,
      ...flags,
      ...(budget === undefined
        ? {}
        : { platformMonthlyBudgetMicroUsd: budget === null ? null : BigInt(budget) }),
      updatedBy: adminId,
    });
    this.logger.log(
      `research.deep settings updated by=${adminId} fields=${Object.keys(dto).sort().join(',')}${availability === undefined ? '' : ` availability=${availability}`}`,
    );
    return this.view();
  }

  async savePlan(
    planSlug: string,
    dto: UpsertDeepPlanDto,
    adminId: string,
  ): Promise<DeepJobAdminView> {
    const { monthlyJobs, ...bounds } = dto;
    await this.rows.upsertPlan({
      ...bounds,
      // Retired: left out, the stored value stays (a new row starts at the column default, 0).
      ...(monthlyJobs === undefined ? {} : { monthlyJobs }),
      planSlug,
      maxCostMicroUsd: dto.maxCostMicroUsd === null ? null : BigInt(dto.maxCostMicroUsd),
      updatedBy: adminId,
    });
    this.logger.log(
      `research.deep plan saved by=${adminId} plan=${planSlug} maxQueries=${String(dto.maxQueries)}`,
    );
    return this.view();
  }

  async removePlan(planSlug: string, adminId: string): Promise<DeepJobAdminView> {
    await this.rows.removePlan(planSlug);
    this.logger.log(`research.deep plan removed by=${adminId} plan=${planSlug}`);
    return this.view();
  }
}
