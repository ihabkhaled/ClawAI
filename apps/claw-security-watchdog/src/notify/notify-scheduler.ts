import { getQuietHours, getRenotifyAfterMinutes } from '../alerting/config';
import { WatchdogAlertStore } from '../alerting/mongo/watchdog-alert-store';
import { toAlertSummary } from '../alerting/utilities/alert-record-mapper.utility';
import { logger } from '../shared/logger';
import { MongoNotifyStore } from './mongo-notify-store';
import { WatchdogNotifier } from './notifier';
import { isQuietAt } from './quiet-hours';
import { weeklyReport } from './report-text';
import { checkSelfTest } from './self-test-alarm';
import { MongoSendOutbox, queueRetry } from './send-outbox';
import { SendRetrier } from './send-retrier';
import type { NotifyStorePort, SendOutboxPort } from './notify.types';

const TICK_MS = 60_000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** Older notifications are left alone, so a first start cannot remind about months of history. */
const REMINDER_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const REMINDERS_PER_TICK = 10;

type ScheduledSender = Pick<WatchdogNotifier, 'sendReminder' | 'sendReport'>;

/**
 * The time-driven work: retries of failed messages, one reminder per unacknowledged high alert, the
 * weekly report and the self-test alarm.
 */
export class NotifyScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private readonly store: NotifyStorePort = new MongoNotifyStore(),
    private readonly sender: ScheduledSender = new WatchdogNotifier(),
    private readonly outbox: SendOutboxPort = new MongoSendOutbox(),
    private readonly retrier: Pick<SendRetrier, 'run'> = new SendRetrier(
      outbox,
      new WatchdogNotifier(),
      new WatchdogAlertStore(),
    ),
  ) {}

  start(): void {
    this.timer = setInterval(() => {
      void this.tick(new Date());
    }, TICK_MS);
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(now: Date): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const jobs = [
        () => this.retrier.run(now),
        () => this.remind(now),
        () => this.weekly(now),
        () => checkSelfTest(this.store, this.sender, this.outbox, now),
      ];
      for (const job of jobs) {
        await job().catch((error: unknown) => {
          logger.error({ error: (error as Error).message }, 'NotifyScheduler.tick: job failed');
        });
      }
    } finally {
      this.running = false;
    }
  }

  async remind(now: Date): Promise<number> {
    const minutes = getRenotifyAfterMinutes();
    if (minutes === 0) return 0;
    const claimed = await this.store.claimReminders(
      now,
      new Date(now.getTime() - REMINDER_MAX_AGE_MS - minutes * 60_000),
      new Date(now.getTime() - minutes * 60_000),
      REMINDERS_PER_TICK,
    );
    for (const alert of claimed) {
      const summary = toAlertSummary(alert);
      try {
        await this.sender.sendReminder(summary);
      } catch (error) {
        logger.error(
          { alertId: alert._id, error: (error as Error).message },
          'NotifyScheduler.remind: reminder failed',
        );
        await queueRetry(this.outbox, { type: 'reminder', alert: summary }, 1, now);
      }
    }
    return claimed.length;
  }

  /** Sent seven days after the last one. The first start only begins the clock. */
  async weekly(now: Date): Promise<boolean> {
    const last = await this.store.getLastSent('weekly');
    if (last === null) {
      await this.store.setLastSent('weekly', now);
      return false;
    }
    if (now.getTime() - last.getTime() < WEEK_MS || isQuietAt(now, getQuietHours())) return false;
    const weekAgo = new Date(now.getTime() - WEEK_MS);
    const report = weeklyReport(
      await this.store.readPeriodStats(weekAgo, now),
      await this.store.readPeriodStats(new Date(weekAgo.getTime() - WEEK_MS), weekAgo),
      await this.store.readOpenAlertCounts(),
    );
    let sent = false;
    try {
      sent = await this.sender.sendReport(report);
    } catch (error) {
      // Not kept for a retry means the clock must not move, so the week is not lost.
      if (!(await queueRetry(this.outbox, { type: 'report', report }, 1, now))) throw error;
      logger.error({ error: (error as Error).message }, 'NotifyScheduler.weekly: will retry');
    }
    await this.store.setLastSent('weekly', now);
    return sent;
  }
}
