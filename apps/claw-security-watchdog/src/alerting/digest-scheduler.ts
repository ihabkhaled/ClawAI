import { randomUUID } from 'node:crypto';
import { logger } from '../shared/logger';
import { getDigestIntervalMs } from './config';
import { WatchdogAlertMailer } from './mailer/watchdog-alert-mailer';
import { WatchdogAlertStore } from './mongo/watchdog-alert-store';
import { toAlertSummary } from './utilities/alert-record-mapper.utility';
import type { WatchdogAlertMailerPort, WatchdogAlertStorePort } from './types/ports.types';

/**
 * Periodically batches every PENDING low-severity alert into one digest email, on the cadence
 * `WATCHDOG_ALERT_DIGEST_INTERVAL_MS` configures (default 1 hour). Never sends more than one
 * email per run, however many alerts it covers.
 */
export class DigestScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly store: WatchdogAlertStorePort = new WatchdogAlertStore(),
    private readonly mailer: WatchdogAlertMailerPort = new WatchdogAlertMailer(),
  ) {}

  start(): void {
    const intervalMs = getDigestIntervalMs();
    logger.info({ intervalMs }, 'DigestScheduler.start: scheduling low-severity digest');
    this.timer = setInterval(() => {
      void this.runOnce();
    }, intervalMs);
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Runs one digest sweep. Returns the number of alerts included (0 when there was nothing
   *  pending). Exposed directly so tests and an on-demand admin trigger do not have to wait on
   *  the timer. */
  async runOnce(): Promise<number> {
    logger.debug('DigestScheduler.runOnce: checking for pending low-severity alerts');
    const digestBatchId = randomUUID();
    const claimed = await this.store.claimLowSeverityDigestBatch(digestBatchId);
    if (claimed.length === 0) {
      logger.debug('DigestScheduler.runOnce: nothing to digest');
      return 0;
    }
    const summaries = claimed.map(toAlertSummary);
    try {
      const sent = await this.mailer.sendDigest(summaries);
      await this.store.markDigestSent(digestBatchId, sent);
      logger.info({ digestBatchId, count: claimed.length }, 'DigestScheduler.runOnce: digest sent');
    } catch (error) {
      // Left in 'digesting' deliberately: the batch stays visible/ack-able on the dashboard
      // either way, and retrying with a fresh batch id would risk a second email for the same
      // alerts if the first send actually succeeded but the confirmation was lost. An operator
      // scanning stuck 'digesting' rows (via the error below) is the recovery path.
      logger.error(
        { digestBatchId, error: (error as Error).message },
        'DigestScheduler.runOnce: digest send failed',
      );
      throw error;
    }
    return claimed.length;
  }
}
