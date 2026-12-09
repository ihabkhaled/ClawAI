import { getWatchdogEventsCollection } from '../../shared/mongo-client';
import { logger } from '../../shared/logger';
import {
  WATCHDOG_ALERT_EVENT_SEVERITIES,
  WATCHDOG_FINDINGS_POLL_BATCH_SIZE,
  WATCHDOG_FINDINGS_POLL_INTERVAL_MS,
} from '../constants/alerting.constants';
import type { WatchdogEvent } from '../types/alerting.types';

export type WatchdogEventHandler = (event: WatchdogEvent) => Promise<void>;

const DAY_MS = 24 * 60 * 60 * 1000;

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Turns `watchdog_events` ('suspicious' / 'confirmed-threat') into alerts without depending on
 * the AI pipeline or on change streams (the deployed Mongo is standalone). On `start()` it first
 * drains the backlog newer than the retention horizon, then polls. The handler is idempotent
 * by event order (see `WatchdogAlertStore.recordEventOccurrence`), so re-reading after a restart
 * never double counts; the cursor is only an optimisation.
 */
export class WatchdogEventsPoller {
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private cursor: { detectedAt: string; id: string } | null = null;
  private running = false;
  private readonly floor: string;

  constructor(
    private readonly handler: WatchdogEventHandler,
    retentionDays: number,
    now: () => Date = () => new Date(),
  ) {
    this.floor = new Date(now().getTime() - retentionDays * DAY_MS).toISOString();
  }

  async start(): Promise<void> {
    await this.pollOnce();
    this.pollTimer = setInterval(() => {
      void this.pollOnce();
    }, WATCHDOG_FINDINGS_POLL_INTERVAL_MS);
    logger.info('WatchdogEventsPoller.start: backlog processed, polling watchdog_events');
  }

  stop(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  /** Drains every pending batch. A handler failure stops the pass and is retried next tick. */
  async pollOnce(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      let batchSize = WATCHDOG_FINDINGS_POLL_BATCH_SIZE;
      while (batchSize === WATCHDOG_FINDINGS_POLL_BATCH_SIZE) {
        batchSize = await this.processBatch();
      }
    } catch (error) {
      logger.error({ error: describeError(error) }, 'WatchdogEventsPoller: poll pass failed');
    } finally {
      this.running = false;
    }
  }

  private async processBatch(): Promise<number> {
    const collection = await getWatchdogEventsCollection<WatchdogEvent>();
    const cursor = this.cursor;
    const events = await collection
      .find({
        severity: { $in: [...WATCHDOG_ALERT_EVENT_SEVERITIES] },
        ...(cursor === null
          ? { detectedAt: { $gte: this.floor } }
          : {
              $or: [
                { detectedAt: { $gt: cursor.detectedAt } },
                { detectedAt: cursor.detectedAt, id: { $gt: cursor.id } },
              ],
            }),
      })
      .sort({ detectedAt: 1, id: 1 })
      .limit(WATCHDOG_FINDINGS_POLL_BATCH_SIZE)
      .toArray();
    for (const event of events) {
      try {
        await this.handler(event);
      } catch (error) {
        logger.error(
          { eventId: event.id, error: describeError(error) },
          'WatchdogEventsPoller: handler failed, will retry next tick',
        );
        return 0;
      }
      this.cursor = { detectedAt: event.detectedAt, id: event.id };
    }
    return events.length;
  }
}
