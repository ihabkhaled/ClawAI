import { logger } from '../shared/logger';
import {
  WATCHDOG_ALERT_SWEEP_INTERVAL_MS,
  WATCHDOG_MONITORING_GAP_RESOLVE_AFTER_MS,
} from './constants/alerting.constants';
import { WatchdogAlertStore } from './mongo/watchdog-alert-store';
import type { WatchdogAlertStorePort } from './types/ports.types';

/**
 * Auto-closes 'monitoring-gap' alerts (watcher blind, config unreadable, silenced) once they have
 * not recurred for 6 hours. 'threat' alerts are never touched: they stay until an admin
 * acknowledges them. A recurrence reopens the alert (see `recordEventOccurrence`).
 */
export class AlertResolutionSweeper {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly store: WatchdogAlertStorePort = new WatchdogAlertStore(),
    private readonly now: () => Date = () => new Date(),
  ) {}

  async start(): Promise<void> {
    await this.runOnce();
    this.timer = setInterval(() => {
      void this.runOnce();
    }, WATCHDOG_ALERT_SWEEP_INTERVAL_MS);
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runOnce(): Promise<number> {
    try {
      const cutoff = new Date(this.now().getTime() - WATCHDOG_MONITORING_GAP_RESOLVE_AFTER_MS);
      const resolved = await this.store.resolveStaleMonitoringGaps(cutoff);
      if (resolved > 0) {
        logger.info({ resolved }, 'AlertResolutionSweeper: auto-resolved stale monitoring gaps');
      }
      return resolved;
    } catch (error) {
      logger.error(
        { error: error instanceof Error ? error.message : String(error) },
        'AlertResolutionSweeper: sweep failed',
      );
      return 0;
    }
  }
}
