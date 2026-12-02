import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { currentRoleHoldsHighlightMoney } from '../../../../common/utilities/live-role.utility';
import { HIGHLIGHT_TOKEN_SWEEP_INTERVAL_MS } from '../constants/highlight-token-meter.constants';
import { HighlightTokenMeterManager } from '../managers/highlight-token-meter.manager';

/**
 * Runs where the token holds are taken (`api` and `all`; never the highlight worker, which holds no
 * secret and no route). Settles or gives back holds whose call is over or whose job is gone. Two
 * replicas sweeping at once is safe: each transition happens once.
 */
@Injectable()
export class HighlightTokenRecoveryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HighlightTokenRecoveryService.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(private readonly meter: HighlightTokenMeterManager) {}

  onModuleInit(): void {
    if (!currentRoleHoldsHighlightMoney()) {
      this.logger.log('The token hold sweep is off: this LIVE_ROLE holds no money');
      return;
    }
    this.timer = setInterval(() => void this.tick(), HIGHLIGHT_TOKEN_SWEEP_INTERVAL_MS);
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
      return await this.meter.sweep();
    } catch (error: unknown) {
      this.logger.warn(
        `token hold sweep failed: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
      return 0;
    } finally {
      this.running = false;
    }
  }
}
