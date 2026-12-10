import { ObjectId, type Collection } from 'mongodb';
import { getDatabase, getWatchdogEventsCollection } from '../../shared/mongo-client';
import { logger } from '../../shared/logger';
import {
  WATCHDOG_ALERT_EVENT_SEVERITIES,
  WATCHDOG_FINDINGS_POLL_BATCH_SIZE,
  WATCHDOG_FINDINGS_POLL_INTERVAL_MS,
} from '../constants/alerting.constants';
import type { WatchdogEvent } from '../types/alerting.types';

export type WatchdogEventHandler = (event: WatchdogEvent) => Promise<void>;

const DAY_MS = 24 * 60 * 60 * 1000;

export const POLLER_STATE_COLLECTION = 'watchdog_poller_state';
const CURSOR_ID = 'alert-events';
/**
 * A restarted poller reads this much again: `_id`s made by two processes within the same second
 * are not ordered. The handler ignores what it already counted.
 */
const RESTART_OVERLAP_SECONDS = 60;

interface CursorDocument {
  _id: string;
  cursor: ObjectId;
}

async function getStateCollection(): Promise<Collection<CursorDocument>> {
  const database = await getDatabase();
  return database.collection<CursorDocument>(POLLER_STATE_COLLECTION);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Turns `watchdog_events` ('suspicious' / 'confirmed-threat') into alerts without depending on
 * the AI pipeline or on change streams (the deployed Mongo is standalone). `start()` begins
 * draining the backlog without waiting for it, then polls. The cursor is saved after every batch,
 * so a restart continues where it stopped; only a first run reads the whole retention horizon. The
 * handler is idempotent (see `WatchdogAlertStore.recordEventOccurrence`), so reading an event
 * again never double counts.
 *
 * The cursor is the `_id` Mongo's driver assigns at insert, NOT `detectedAt`: some watchers stamp
 * the source log's time, so an event can be inserted with a time behind ones already read. All
 * events are inserted by this one process, in order, by one writer (`shared/event-bus.ts`), so
 * `_id` only grows.
 */
export class WatchdogEventsPoller {
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private cursor: ObjectId | null = null;
  private running = false;
  private readonly floor: string;

  constructor(
    private readonly handler: WatchdogEventHandler,
    retentionDays: number,
    now: () => Date = () => new Date(),
  ) {
    this.floor = new Date(now().getTime() - retentionDays * DAY_MS).toISOString();
  }

  /** Returns at once: a long backlog must not delay the schedulers started after this. */
  start(): Promise<void> {
    this.pollTimer = setInterval(() => {
      void this.pollOnce();
    }, WATCHDOG_FINDINGS_POLL_INTERVAL_MS);
    void this.pollOnce();
    logger.info('WatchdogEventsPoller.start: polling watchdog_events');
    return Promise.resolve();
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
      await this.restoreCursor();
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

  /** A read that fails only costs a replay of the backlog, so it never stops alerting. */
  private async restoreCursor(): Promise<void> {
    if (this.cursor !== null) {
      return;
    }
    try {
      const saved = await (await getStateCollection()).findOne({ _id: CURSOR_ID });
      if (saved !== null) {
        const seconds = Math.floor(saved.cursor.getTimestamp().getTime() / 1000);
        this.cursor = ObjectId.createFromTime(seconds - RESTART_OVERLAP_SECONDS);
      }
    } catch (error) {
      logger.warn({ error: describeError(error) }, 'WatchdogEventsPoller: cursor not restored');
    }
  }

  private async saveCursor(cursor: ObjectId): Promise<void> {
    try {
      const state = await getStateCollection();
      await state.updateOne({ _id: CURSOR_ID }, { $set: { cursor } }, { upsert: true });
    } catch (error) {
      logger.warn({ error: describeError(error) }, 'WatchdogEventsPoller: cursor not saved');
    }
  }

  private async processBatch(): Promise<number> {
    const collection = await getWatchdogEventsCollection<WatchdogEvent>();
    const events = await collection
      .find(
        {
          severity: { $in: [...WATCHDOG_ALERT_EVENT_SEVERITIES] },
          detectedAt: { $gte: this.floor },
          ...(this.cursor === null ? {} : { _id: { $gt: this.cursor } }),
        },
        // Without the hint the planner may pick `detectedAt` and sort the whole backlog per batch.
        { hint: { _id: 1 } },
      )
      .sort({ _id: 1 })
      .limit(WATCHDOG_FINDINGS_POLL_BATCH_SIZE)
      .toArray();
    let handled: ObjectId | null = null;
    let failed = false;
    for (const event of events) {
      try {
        await this.handler(event);
      } catch (error) {
        logger.error(
          { eventId: event.id, error: describeError(error) },
          'WatchdogEventsPoller: handler failed, will retry next tick',
        );
        failed = true;
        break;
      }
      this.cursor = event._id;
      handled = event._id;
    }
    if (handled !== null) {
      await this.saveCursor(handled);
    }
    return failed ? 0 : events.length;
  }
}
