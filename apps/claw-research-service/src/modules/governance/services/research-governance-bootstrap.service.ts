import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';

import {
  COST_RETENTION_DAYS,
  COST_SWEEP_INTERVAL_MS,
  MS_PER_DAY,
  PLAN_LIMIT_SEED,
} from '../constants/research-governance.constants';
import { ResearchCostEntryRepository } from '../repositories/research-cost-entry.repository';
import { ResearchPlanLimitRepository } from '../repositories/research-plan-limit.repository';
import { currentRoleRunsApiLoops } from '../../../common/utilities/research-role.utility';

/**
 * Seeds the plan rows create-if-missing (an admin's edit is never overwritten)
 * and deletes cost rows past the retention at boot and once a day.
 */
@Injectable()
export class ResearchGovernanceBootstrapService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ResearchGovernanceBootstrapService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly planLimits: ResearchPlanLimitRepository,
    private readonly entries: ResearchCostEntryRepository,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    // Seeds and sweeps belong to the API role; the worker container must not repeat them.
    if (!currentRoleRunsApiLoops()) {
      return;
    }
    await this.seed();
    void this.sweep();
    this.timer = setInterval(() => void this.sweep(), COST_SWEEP_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** A failed seed is logged, never fatal: a plan with no row gets no deep level. */
  private async seed(): Promise<void> {
    try {
      const created = await this.planLimits.createMissing(
        PLAN_LIMIT_SEED.map((plan) => ({
          planSlug: plan.planSlug,
          maxDepth: plan.maxDepth,
          monthlyDeepRuns: plan.monthlyDeepRuns,
          monthlyMediaMinutes: plan.monthlyMediaMinutes,
        })),
      );
      if (created > 0) {
        this.logger.log(`research.governance seeded plans=${String(created)}`);
      }
    } catch (error) {
      this.logger.error(
        `research.governance seed failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  private async sweep(): Promise<void> {
    try {
      const before = new Date(Date.now() - COST_RETENTION_DAYS * MS_PER_DAY);
      const deleted = await this.entries.deleteStartedBefore(before);
      if (deleted > 0) {
        this.logger.log(`research.cost swept deleted=${String(deleted)}`);
      }
    } catch (error) {
      this.logger.warn(
        `research.cost sweep failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }
}
