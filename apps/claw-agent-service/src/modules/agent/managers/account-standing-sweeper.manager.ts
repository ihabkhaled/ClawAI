import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { ACCOUNT_STANDING_SWEEP_MS } from '../constants/account-standing.constants';
import { AccountStandingService } from '../services/account-standing.service';

/** Session keys and runner tokens never refresh, so their owner is re-judged on a timer (ADR-269). */
@Injectable()
export class AccountStandingSweeperManager {
  private readonly logger = new Logger(AccountStandingSweeperManager.name);
  private running = false;

  constructor(private readonly standing: AccountStandingService) {}

  @Interval(ACCOUNT_STANDING_SWEEP_MS)
  async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.standing.sweep();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`run: sweep not completed (${message})`);
    } finally {
      this.running = false;
    }
  }
}
