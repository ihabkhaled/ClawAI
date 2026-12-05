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

/**
 * Events waiting to be durably persisted to Mongo. `emitWatchdogEvent` pushes onto this queue
 * synchronously so a caller sees its event accepted immediately; `drainPersistQueue` empties it
 * in the background.
 */
const pendingPersistQueue: WatchdogEvent[] = [];

/** Guards against two drain loops racing the same queue. */
const drainState = { isDraining: false };

/** Backoff between persist attempts, so a down Mongo is retried, not hammered. */
const RETRY_DELAY_MS = 2_000;

function wait(delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, delayMs);
  });
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function drainPersistQueue(): Promise<void> {
  if (drainState.isDraining) {
    return;
  }
  drainState.isDraining = true;
  try {
    while (pendingPersistQueue.length > 0) {
      const nextEvent = pendingPersistQueue[0];
      if (nextEvent === undefined) {
        break;
      }
      try {
        const eventsCollection = await getWatchdogEventsCollection<WatchdogEvent>();
        await eventsCollection.insertOne({ ...nextEvent });
        pendingPersistQueue.shift();
      } catch (error) {
        logger.warn(
          { error: describeError(error), eventId: nextEvent.id, domain: nextEvent.domain },
          'watchdog event persist failed; retrying',
        );
        await wait(RETRY_DELAY_MS);
      }
    }
  } finally {
    drainState.isDraining = false;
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

/**
 * Records a watchdog event. The event is queued in memory immediately — this function never
 * throws and never awaits Mongo — and persisted to the `watchdog_events` collection in the
 * background. A watcher's detection loop calls this on every tick; it must never crash because
 * Mongo is briefly unreachable, so persistence failures are logged and retried, never thrown.
 * Every registered {@link onWatchdogEvent} listener is also notified synchronously, before the
 * persist queue is touched.
 */
export function emitWatchdogEvent(event: WatchdogEvent): void {
  notifyListeners(event);
  pendingPersistQueue.push(event);
  void drainPersistQueue().catch((error: unknown) => {
    // drainPersistQueue already retries every failure internally; reaching here means the loop
    // itself threw (a programming error, not a down Mongo), which must still never propagate to
    // the watcher that called emitWatchdogEvent.
    logger.error({ error: describeError(error) }, 'watchdog event drain loop crashed unexpectedly');
  });
}
