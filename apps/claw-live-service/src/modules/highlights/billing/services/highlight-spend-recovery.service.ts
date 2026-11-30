import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { currentRoleHoldsHighlightMoney } from '../../../../common/utilities/live-role.utility';
import {
  HIGHLIGHT_ABANDONED_LEASE_GRACE_MS,
  HIGHLIGHT_SPEND_RECOVERY_BATCH,
  HIGHLIGHT_SPEND_RECOVERY_INTERVAL_MS,
} from '../constants/highlight-billing.constants';
import { HighlightSpendRecoveryManager } from '../managers/highlight-spend-recovery.manager';

/**
 * Runs where the money is held (`api` and `all`; never the highlight worker, ADR-237). Sweeps
 * reservations of jobs no worker holds (a crashed job that is never claimed again). A job
 * that is claimed again recovers its own rows before its next reservation. Two replicas sweeping at
 * once is safe: a release and a settlement each happen once.
 */
@Injectable()
export class HighlightSpendRecoveryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HighlightSpendRecoveryService.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(private readonly recovery: HighlightSpendRecoveryManager) {}

  onModuleInit(): void {
    if (!currentRoleHoldsHighlightMoney()) {
      this.logger.log('The spend recovery sweep is off: this LIVE_ROLE holds no money');
      return;
    }
    this.timer = setInterval(() => void this.tick(), HIGHLIGHT_SPEND_RECOVERY_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      return await this.recovery.recoverAbandoned(
        new Date(Date.now() - HIGHLIGHT_ABANDONED_LEASE_GRACE_MS),
        HIGHLIGHT_SPEND_RECOVERY_BATCH,
      );
    } catch (error: unknown) {
      this.logger.warn(
        `spend recovery failed: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
      return 0;
    } finally {
      this.running = false;
    }
  }
}
