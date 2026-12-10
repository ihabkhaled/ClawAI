import { randomUUID } from 'node:crypto';
import { MongoNotifyStore } from '../notify/mongo-notify-store';
import { WatchdogNotifier } from '../notify/notifier';
import { isQuietAt } from '../notify/quiet-hours';
import { headline } from '../notify/report-text';
import { MongoSendOutbox, queueRetry } from '../notify/send-outbox';
import { logger } from '../shared/logger';
import { getDigestIntervalMs, getQuietHours } from './config';
import { WatchdogAlertStore } from './mongo/watchdog-alert-store';
import { toAlertSummary } from './utilities/alert-record-mapper.utility';
import type { WatchdogAlertSummary } from './types/alerting.types';
import type { NotifyStorePort, SendOutboxPort } from '../notify/notify.types';
import type { WatchdogAlertStorePort } from './types/ports.types';

const TICK_MS = 5 * 60 * 1000;
/** A served request sends the digest early at most this often: one is easy to produce every tick. */
const EARLY_FLUSH_MIN_GAP_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const TOTALS_UNREADABLE = 'The attack totals could not be read. Check the dashboard.';

export interface DigestSender {
  sendDigest(alerts: readonly WatchdogAlertSummary[], lead?: string): Promise<boolean>;
}

/**
 * Batches every PENDING low-severity alert into one digest, once per
 * `WATCHDOG_ALERT_DIGEST_INTERVAL_MS` (default 1 day) and not during quiet hours. A served request
 * waiting in the batch sends it at the next tick, quiet hours or not, but at most once an hour.
 * Never sends more than one message per channel per run, however many alerts it covers.
 */
export class DigestScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly store: WatchdogAlertStorePort = new WatchdogAlertStore(),
    private readonly sender: DigestSender = new WatchdogNotifier(),
    private readonly notifyStore: NotifyStorePort = new MongoNotifyStore(),
    private readonly outbox: SendOutboxPort = new MongoSendOutbox(),
  ) {}

  start(): void {
    const intervalMs = getDigestIntervalMs();
    logger.info({ intervalMs }, 'DigestScheduler.start: scheduling low-severity digest');
    this.timer = setInterval(
      () => {
        void this.tick(new Date()).catch((error: unknown) => {
          logger.error({ error: (error as Error).message }, 'DigestScheduler.tick: failed');
        });
      },
      Math.min(TICK_MS, intervalMs),
    );
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Sends the digest if it is due. The last send time is stored, so a restart does not reset it. */
  async tick(now: Date): Promise<number> {
    const last = await this.notifyStore.getLastSent('digest');
    if (last === null) {
      await this.notifyStore.setLastSent('digest', now);
    }
    const early = await this.notifyStore.getLastSent('digest-early');
    // What the totals cover: everything since a digest last went out, early or not.
    const since = early !== null && (last === null || early > last) ? early : (last ?? undefined);
    const due =
      last !== null &&
      now.getTime() - last.getTime() >= getDigestIntervalMs() &&
      !isQuietAt(now, getQuietHours());
    if (due) {
      await this.notifyStore.setLastSent('digest', now);
      return this.runOnce(now, since);
    }
    if (early !== null && now.getTime() - early.getTime() < EARLY_FLUSH_MIN_GAP_MS) return 0;
    if (!(await this.notifyStore.hasPendingServedAlert())) return 0;
    await this.notifyStore.setLastSent('digest-early', now);
    return this.runOnce(now, since);
  }

  /** Runs one digest sweep. Returns the number of alerts included (0 when there was nothing
   *  pending). Exposed directly so tests and an on-demand admin trigger do not have to wait on
   *  the timer. */
  async runOnce(now: Date = new Date(), since?: Date): Promise<number> {
    logger.debug('DigestScheduler.runOnce: checking for pending low-severity alerts');
    const digestBatchId = randomUUID();
    const claimed = await this.store.claimLowSeverityDigestBatch(digestBatchId);
    if (claimed.length === 0) {
      logger.debug('DigestScheduler.runOnce: nothing to digest');
      return 0;
    }
    const summaries = claimed.map(toAlertSummary);
    const lead = await this.lead(now, since);
    let sent: boolean;
    try {
      sent = await this.sender.sendDigest(summaries, lead);
    } catch (error) {
      logger.error(
        { digestBatchId, error: (error as Error).message },
        'DigestScheduler.runOnce: digest send failed',
      );
      // The batch stays `digesting` until a retry succeeds or the last one is given up.
      const message = { type: 'digest', alerts: summaries, lead, batchId: digestBatchId } as const;
      if (!(await queueRetry(this.outbox, message, 1, now))) {
        await this.store.markDigestSent(digestBatchId, false);
      }
      return claimed.length;
    }
    await this.store.markDigestSent(digestBatchId, sent);
    logger.info(
      { digestBatchId, count: claimed.length, sent },
      'DigestScheduler.runOnce: digest done',
    );
    return claimed.length;
  }

  /**
   * The one-sentence summary since the last digest (the last day when there was none), saying which.
   * A failed read says so; it never reads as quiet.
   */
  private async lead(now: Date, since?: Date): Promise<string> {
    try {
      const from = since ?? new Date(now.getTime() - DAY_MS);
      const period = since === undefined ? 'In the last 24 hours' : 'Since the last digest';
      return `${period}: ${headline(await this.notifyStore.readPeriodStats(from, now))}`;
    } catch (error) {
      logger.warn({ error: (error as Error).message }, 'DigestScheduler: totals unreadable');
      return TOTALS_UNREADABLE;
    }
  }
}
