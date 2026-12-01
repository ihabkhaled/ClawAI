import { Injectable, Logger } from '@nestjs/common';

import { toInputJson } from '../../../common/utilities/prisma-json.utility';
import { Prisma } from '../../../generated/prisma';
import { GOVERNANCE_CACHE_TTL_MS } from '../constants/research-governance.constants';
import { ResearchGovernanceConfigRepository } from '../repositories/research-governance-config.repository';
import { ResearchPlanLimitRepository } from '../repositories/research-plan-limit.repository';
import {
  defaultGovernanceSettings,
  defaultLevelBudgets,
  toGovernanceSettings,
  toPlanLimit,
} from '../utilities/governance-settings.utility';
import type { UpsertResearchPlanLimitDto } from '../dto/research-plan-limit.dto';
import type { UpdateResearchGovernanceDto } from '../dto/update-research-governance.dto';
import type {
  GovernanceSettings,
  GovernanceView,
  PlanLimit,
} from '../types/research-governance.types';

/**
 * The admin's research settings (database, no env var), cached for a short time
 * because every research run reads them. A save clears the cache of this process.
 */
@Injectable()
export class ResearchGovernanceSettingsService {
  private readonly logger = new Logger(ResearchGovernanceSettingsService.name);
  private cached: { settings: GovernanceSettings; plans: PlanLimit[]; until: number } | null = null;

  constructor(
    private readonly configs: ResearchGovernanceConfigRepository,
    private readonly planLimits: ResearchPlanLimitRepository,
  ) {}

  /**
   * Settings and plan rows for a run. Never throws: an unreadable database gives
   * the built-in settings and NO plan rows, which allows no deep level.
   */
  async current(): Promise<{ settings: GovernanceSettings; plans: PlanLimit[] }> {
    if (this.cached !== null && this.cached.until > Date.now()) {
      return this.cached;
    }
    try {
      const view = await this.read();
      this.cached = { ...view, until: Date.now() + GOVERNANCE_CACHE_TTL_MS };
      return this.cached;
    } catch (error) {
      this.logger.warn(
        `research.governance settings unreadable: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return { settings: defaultGovernanceSettings(), plans: [] };
    }
  }

  async view(): Promise<GovernanceView> {
    return { ...(await this.read()), defaultLevelBudgets: defaultLevelBudgets() };
  }

  async update(dto: UpdateResearchGovernanceDto, adminId: string): Promise<GovernanceView> {
    const { levelBudgets, unitCosts, ...scalars } = dto;
    await this.configs.upsert({
      ...scalars,
      ...(levelBudgets === undefined
        ? {}
        : { levelBudgets: levelBudgets === null ? Prisma.DbNull : toInputJson(levelBudgets) }),
      ...(unitCosts === undefined ? {} : { unitCosts: toInputJson(unitCosts) }),
      updatedBy: adminId,
    });
    this.cached = null;
    this.logger.log(
      `research.governance updated by=${adminId} fields=${Object.keys(dto).sort().join(',')}`,
    );
    return this.view();
  }

  async savePlan(
    planSlug: string,
    dto: UpsertResearchPlanLimitDto,
    adminId: string,
  ): Promise<GovernanceView> {
    await this.planLimits.upsert({
      planSlug,
      maxDepth: dto.maxDepth,
      monthlyDeepRuns: dto.monthlyDeepRuns,
      ...(dto.monthlyMediaMinutes === undefined
        ? {}
        : { monthlyMediaMinutes: dto.monthlyMediaMinutes }),
      monthlyBudgetMicroUsd:
        dto.monthlyBudgetMicroUsd === null ? null : BigInt(dto.monthlyBudgetMicroUsd),
      updatedBy: adminId,
    });
    this.cached = null;
    this.logger.log(
      `research.governance plan saved by=${adminId} plan=${planSlug} maxDepth=${String(dto.maxDepth)} deepRuns=${String(dto.monthlyDeepRuns)}`,
    );
    return this.view();
  }

  async removePlan(planSlug: string, adminId: string): Promise<GovernanceView> {
    await this.planLimits.remove(planSlug);
    this.cached = null;
    this.logger.log(`research.governance plan removed by=${adminId} plan=${planSlug}`);
    return this.view();
  }

  private async read(): Promise<{ settings: GovernanceSettings; plans: PlanLimit[] }> {
    const [row, plans] = await Promise.all([this.configs.find(), this.planLimits.list()]);
    return { settings: toGovernanceSettings(row), plans: plans.map((plan) => toPlanLimit(plan)) };
  }
}
