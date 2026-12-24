import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { RUN_LEDGER_MS_PER_MINUTE } from '../constants/run-ledger.constants';
import { RunLedgerRepository } from '../repositories/run-ledger.repository';
import { RunLedgerSettingsManager } from './run-ledger-settings.manager';

/**
 * Removes claims past their time: once at start, then every `runLedger.retentionMinutes`, the setting that also dated
 * them, so a row lives at most about twice that long. The timer never holds the process open.
 */
@Injectable()
export class RunLedgerSweeper implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RunLedgerSweeper.name);
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(
    private readonly rows: RunLedgerRepository,
    private readonly settings: RunLedgerSettingsManager,
  ) {}

  onModuleInit(): void {
    void this.sweepAndRepeat();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  /** Returns how many rows it removed. */
  async sweep(now: Date = new Date()): Promise<number> {
    try {
      return await this.rows.deleteExpired(now);
    } catch {
      this.logger.error('sweep: the run ledger sweep failed; it runs again later');
      return 0;
    }
  }

  private async sweepAndRepeat(): Promise<void> {
    await this.sweep();
    const delayMs = await this.settings
      .load()
      .then((settings) => settings.retentionMs)
      .catch(() => RUN_LEDGER_MS_PER_MINUTE);
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.sweepAndRepeat(), delayMs);
    this.timer.unref();
  }
}
