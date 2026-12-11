import { randomUUID } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { getWatchdogEventsCollection } from './mongo-client.js';
import { logger } from './logger.js';

export type WatchdogDomain =
  | 'log'
  | 'network'
  | 'nginx'
  | 'container'
  | 'mcp'
  | 'db-postgres'
  | 'db-redis'
  | 'db-mongo'
  | 'cert'
  | 'vuln';

/** The only three severities a `WatchdogEvent` can carry. Kept as its own export so a consumer
 * never has to reach into `WatchdogEvent['severity']` to name this union. */
export type WatchdogSeverity = 'info' | 'suspicious' | 'confirmed-threat';

export interface WatchdogEvent {
  id: string;
  domain: WatchdogDomain;
  severity: WatchdogSeverity;
  source: string;
  detectedAt: string;
  summary: string;
  rawEvidence: Record<string, unknown>;
}

/** Most events held in memory while Mongo is slow or down; more are dropped and counted. */
export const EVENT_QUEUE_MAX = 10_000;
/** Extra room only a confirmed threat may use, so a flood of noise cannot push one out. */
export const EVENT_QUEUE_THREAT_RESERVE = 1_000;
/** Events written per round trip. */
export const EVENT_PERSIST_BATCH_SIZE = 500;
export const EVENT_QUEUE_GAP_SOURCE = 'watchdog-event-queue';

/**
 * Events waiting to be durably persisted to Mongo. `emitWatchdogEvent` pushes onto this queue
 * synchronously so a caller sees its event accepted immediately; `drainPersistQueue` empties it
 * in the background.
 */
const pendingPersistQueue: WatchdogEvent[] = [];

/** Guards against two drain loops racing the same queue. */
const drainState = { isDraining: false };

/** One overflow, from the first dropped event until the queue is empty again. */
const overflow: { dropped: number; report: WatchdogEvent | null } = { dropped: 0, report: null };

/** Backoff between persist attempts, so a down Mongo is retried, not hammered. */
const RETRY_DELAY_MS = 2_000;

type PersistedEvent = WatchdogEvent & { _id: ObjectId };

function wait(delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, delayMs);
  });
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Writes one batch, in order (the alert poller relies on `_id` only growing). A retry upserts by
 * `_id`, because the failed attempt may have written part of the batch.
 */
async function persist(batch: PersistedEvent[], isRetry: boolean): Promise<void> {
  const events = await getWatchdogEventsCollection<PersistedEvent>();
  if (!isRetry) {
    await events.insertMany(batch);
    return;
  }
  await events.bulkWrite(
    batch.map((event) => ({
      replaceOne: { filter: { _id: event._id }, replacement: event, upsert: true },
    })),
  );
}

async function persistUntilWritten(batch: PersistedEvent[]): Promise<void> {
  for (let isRetry = false; ; isRetry = true) {
    try {
      await persist(batch, isRetry);
      return;
    } catch (error) {
      logger.warn(
        { error: describeError(error), events: batch.length, queued: pendingPersistQueue.length },
        'watchdog event persist failed; retrying',
      );
      await wait(RETRY_DELAY_MS);
    }
  }
}

async function drainPersistQueue(): Promise<void> {
  if (drainState.isDraining) {
    return;
  }
  drainState.isDraining = true;
  try {
    while (pendingPersistQueue.length > 0) {
      const batch = pendingPersistQueue
        .splice(0, EVENT_PERSIST_BATCH_SIZE)
        .map((event) => ({ ...event, _id: new ObjectId() }));
      await persistUntilWritten(batch);
      await notifyPersisted(batch);
    }
    if (overflow.report !== null) {
      logger.warn({ dropped: overflow.dropped }, 'watchdog event queue recovered');
      overflow.dropped = 0;
      overflow.report = null;
    }
  } finally {
    drainState.isDraining = false;
  }
}

/** Called with each batch once it is in `watchdog_events`. */
export type PersistedEventsHook = (events: readonly WatchdogEvent[]) => Promise<void>;

const persistedHooks = new Set<PersistedEventsHook>();

/**
 * Subscribes to the batches that were really stored, in the order they were stored (at most
 * {@link EVENT_PERSIST_BATCH_SIZE} events each). The hook is awaited, so it must stay bounded work;
 * one that fails is logged and never loses or repeats an event. Returns an `unsubscribe` function.
 */
export function onWatchdogEventsPersisted(hook: PersistedEventsHook): () => void {
  persistedHooks.add(hook);
  return () => {
    persistedHooks.delete(hook);
  };
}

async function notifyPersisted(batch: readonly WatchdogEvent[]): Promise<void> {
  for (const hook of persistedHooks) {
    try {
      await hook(batch);
    } catch (error) {
      logger.error(
        { error: describeError(error), events: batch.length },
        'a stored-events hook failed; the events themselves are stored',
      );
    }
  }
}

/** In-memory subscribers registered via {@link onWatchdogEvent}. */
const listeners = new Set<(event: WatchdogEvent) => void>();

/**
 * Subscribes to every event passed to {@link emitWatchdogEvent}, called synchronously and
 * in-process (no Mongo round-trip) the instant a watcher emits. Returns an `unsubscribe`
 * function. A listener that throws is caught and logged — it can never stop another listener
 * from running or crash the watcher that emitted the event.
 */
export function onWatchdogEvent(listener: (event: WatchdogEvent) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners(event: WatchdogEvent): void {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch (error) {
      logger.error(
        { error: describeError(error), eventId: event.id },
        'watchdog event listener threw; continuing with the remaining listeners',
      );
    }
  }
}

/** The one monitoring-gap event of an overflow. Its summary is fixed so repeats share an alert. */
function overflowReport(): WatchdogEvent {
  return {
    id: randomUUID(),
    domain: 'log',
    severity: 'suspicious',
    source: EVENT_QUEUE_GAP_SOURCE,
    detectedAt: new Date().toISOString(),
    summary: 'The watchdog dropped events because it could not store them fast enough',
    rawEvidence: { kind: 'monitoring-gap', check: 'event-queue', dropped: 0 },
  };
}

function enqueue(event: WatchdogEvent): void {
  const room =
    event.severity === 'confirmed-threat'
      ? EVENT_QUEUE_MAX + EVENT_QUEUE_THREAT_RESERVE
      : EVENT_QUEUE_MAX;
  if (pendingPersistQueue.length < room) {
    pendingPersistQueue.push(event);
    return;
  }
  overflow.dropped += 1;
  if (overflow.report === null) {
    overflow.report = overflowReport();
    logger.error({ limit: EVENT_QUEUE_MAX }, 'watchdog event queue full; dropping events');
    notifyListeners(overflow.report);
    pendingPersistQueue.push(overflow.report);
  }
  // Counts up until the report itself is written.
  overflow.report.rawEvidence['dropped'] = overflow.dropped;
}

/**
 * Records a watchdog event. The event is queued in memory immediately — this function never
 * throws and never awaits Mongo — and persisted to the `watchdog_events` collection in the
 * background. A watcher's detection loop calls this on every tick; it must never crash because
 * Mongo is briefly unreachable, so persistence failures are logged and retried, never thrown.
 * The queue holds at most {@link EVENT_QUEUE_MAX} events; beyond that events are dropped, counted,
 * and reported once as a monitoring gap.
 * Every registered {@link onWatchdogEvent} listener is also notified synchronously, before the
 * persist queue is touched.
 */
export function emitWatchdogEvent(event: WatchdogEvent): void {
  notifyListeners(event);
  enqueue(event);
  void drainPersistQueue().catch((error: unknown) => {
    // drainPersistQueue already retries every failure internally; reaching here means the loop
    // itself threw (a programming error, not a down Mongo), which must still never propagate to
    // the watcher that called emitWatchdogEvent.
    logger.error({ error: describeError(error) }, 'watchdog event drain loop crashed unexpectedly');
  });
}
