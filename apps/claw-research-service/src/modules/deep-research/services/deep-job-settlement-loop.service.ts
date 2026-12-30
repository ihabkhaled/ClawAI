import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { DeepResearchSettlement } from '@claw/shared-types';

import { currentRoleRunsApiLoops } from '../../../common/utilities/research-role.utility';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { DeepAllowanceClient } from '../clients/deep-allowance.client';
import { DEEP_MS_PER_SECOND, DEEP_OLDEST_OWED_METRIC } from '../constants/deep-admission.constants';
import { ResearchMetricsService } from '../../metrics/services/research-metrics.service';
import { DeepAllowanceUnavailableError } from '../errors/deep-allowance-unavailable.error';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DEFAULT_DEEP_ADMISSION_LIMITS } from '../utilities/deep-admission-limits.utility';
import { DeepJobPauseManager } from '../managers/deep-job-pause.manager';
import { DeepAdmissionLimitsService } from './deep-admission-limits.service';
import { DeepJobSettlementService } from './deep-job-settlement.service';

/**
 * The sweep that makes an outage at auth-service harmless: it sends every settlement a finished job still
 * owes, and it releases starts that were written down but never answered (the process died while auth-service
 * was asked). It also ends the pauses nobody answered in time and asks again about top-ups. Runs in every process that loads the module; a doubled round is harmless because every call is idempotent.
 */
@Injectable()
export class DeepJobSettlementLoopService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(DeepJobSettlementLoopService.name);
  private timer: NodeJS.Timeout | null = null;
  private stopping = false;
  private oldestOwed = 0;

  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly settlement: DeepJobSettlementService,
    private readonly allowance: DeepAllowanceClient,
    @Optional() private readonly limits?: DeepAdmissionLimitsService,
    @Optional() private readonly metrics?: ResearchMetricsService,
    @Optional() private readonly pauses?: DeepJobPauseManager,
  ) {}

  onApplicationBootstrap(): void {
    // The sweep belongs to the API role (and `all`); a worker container only settles the jobs it ends itself.
    if (!currentRoleRunsApiLoops()) {
      this.logger.log('research.deep settlement sweep not started in this role');
      return;
    }
    this.metrics?.registerSection(() => this.renderGauge());
    this.schedule();
  }

  onModuleDestroy(): void {
    this.stopping = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** One round. Public so a test (and an operator's one-off call) can run it without waiting for the timer. */
  async runOnce(): Promise<{ settled: number; released: number }> {
    // First: a pause that ends here owes its settlement at once. Never throws.
    await this.pauses?.sweep();
    const settled = await this.settlement.retryOwed();
    const released = await this.releaseStarts();
    await this.measureOldestOwed();
    return { settled, released };
  }

  /**
   * A start never answered by auth-service: its hold (if there is one) is RELEASED, then the row is removed.
   * A retry of the same request inside the stale window re-used the same hold instead (auth-service is
   * idempotent on the request key), so one key never holds twice.
   */
  async releaseStarts(now: Date = new Date()): Promise<number> {
    const limits = this.limits?.current() ?? DEFAULT_DEEP_ADMISSION_LIMITS;
    const before = new Date(now.getTime() - limits.admissionStaleSeconds * DEEP_MS_PER_SECOND);
    let released = 0;
    for (const row of await this.jobs.claimStalePending(before, limits.settlementBatch)) {
      if (row.requestKey === null) {
        continue;
      }
      try {
        await this.allowance.settle({
          userId: row.userId,
          requestId: row.requestKey,
          settlement: DeepResearchSettlement.RELEASE,
        });
      } catch (error) {
        if (!(error instanceof DeepAllowanceUnavailableError)) {
          this.logger.warn(
            `research.deep stale release failed job=${row.id}: ${describeErrorForLog(error)}`,
          );
        }
        break;
      }
      if (await this.jobs.discardPending(row.id)) {
        released += 1;
      }
    }
    return released;
  }

  /** Seconds the oldest ended job has waited for its settlement (0 when none): the alert reads it. */
  oldestOwedSeconds(): number {
    return this.oldestOwed;
  }

  private async measureOldestOwed(): Promise<void> {
    const since = await this.jobs.oldestUnsettledSince();
    this.oldestOwed =
      since === null
        ? 0
        : Math.max(0, Math.floor((Date.now() - since.getTime()) / DEEP_MS_PER_SECOND));
  }

  private renderGauge(): string {
    return [
      `# HELP ${DEEP_OLDEST_OWED_METRIC} Age in seconds of the oldest ended Deep research job still owed a settlement with auth-service (0 when none).`,
      `# TYPE ${DEEP_OLDEST_OWED_METRIC} gauge`,
      `${DEEP_OLDEST_OWED_METRIC} ${String(this.oldestOwed)}`,
      '',
    ].join('\n');
  }

  private schedule(): void {
    if (this.stopping) {
      return;
    }
    const seconds = (this.limits?.current() ?? DEFAULT_DEEP_ADMISSION_LIMITS)
      .settlementRetrySeconds;
    this.timer = setTimeout(() => {
      void this.runOnce()
        .catch((error: unknown) =>
          this.logger.warn(`research.deep settlement round failed: ${describeErrorForLog(error)}`),
        )
        .finally(() => this.schedule());
    }, seconds * DEEP_MS_PER_SECOND);
    this.timer.unref();
  }
}
