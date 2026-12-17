import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';

import { CachedSettingsReader } from '@claw/shared-settings';

import { RESEARCH_SOURCE_SWEEP_INTERVAL_MS } from '../../../common/constants/research-engine.constants';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { MS_PER_DAY } from '../../governance/constants/research-governance.constants';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { ResearchClaimRepository } from '../../validation/repositories/research-claim.repository';
import { ResearchSourceRepository } from '../repositories/research-source.repository';
import { currentRoleRunsApiLoops } from '../../../common/utilities/research-role.utility';

/**
 * Deletes `research_sources` rows (and the claims checked against them) older than
 * `research.sourceRetentionDays` (30 by default, raise-only up to 90), once at boot and then hourly.
 * The timer is unref'd (it never keeps the process alive) and cleared on shutdown. Idempotent:
 * several replicas or a doubled tick are harmless.
 *
 * The number is read at each sweep. It is RAISE-ONLY: the registry refuses anything under 30, and
 * the sweep never uses less than the key's own minimum even if a reader answered otherwise, so no
 * setting, rollback or stale row can make this delete more than the 30 days it always deleted.
 */
@Injectable()
export class ResearchSourceRetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ResearchSourceRetentionService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly sources: ResearchSourceRepository,
    private readonly settings: CachedSettingsReader,
    @Optional() private readonly claims?: ResearchClaimRepository,
  ) {}

  onModuleInit(): void {
    // Seeds and sweeps belong to the API role; the worker container must not repeat them.
    if (!currentRoleRunsApiLoops()) {
      return;
    }
    void this.safeSweep();
    this.timer = setInterval(() => void this.safeSweep(), RESEARCH_SOURCE_SWEEP_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Returns how many rows were deleted. */
  async sweep(now: Date = new Date()): Promise<number> {
    const retentionDays = this.retentionDays();
    const cutoff = new Date(now.getTime() - retentionDays * MS_PER_DAY);
    await this.claims?.deleteOlderThan(cutoff);
    const deleted = await this.sources.deleteOlderThan(cutoff);
    this.logger.log(
      `research.sources.swept deleted=${String(deleted)} retentionDays=${String(retentionDays)}`,
    );
    return deleted;
  }

  private retentionDays(): number {
    const definition = researchSettingsRegistry.settings.sourceRetentionDays;
    return Math.max(definition.min, this.settings.get(definition));
  }

  private async safeSweep(): Promise<void> {
    try {
      await this.sweep();
    } catch (error) {
      this.logger.warn(`research.sources.sweep_failed: ${describeErrorForLog(error)}`);
    }
  }
}
