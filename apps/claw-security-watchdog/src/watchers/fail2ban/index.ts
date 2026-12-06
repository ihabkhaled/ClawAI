import path from 'node:path';

import { emitWatchdogEvent, type WatchdogEvent } from '../../shared/event-bus';
import { logger } from '../../shared/logger';
import { reportWatcherActive } from '../../self-protection/watcher-reporter';
import {
  loadHostCollectorDir,
  readCollectorFile,
  reportCollectorProblem,
} from '../network/collector-reader';

import { recordFail2banActionInMongo, type RecordFail2banAction } from './actions-store';
import {
  type BurstSummary,
  buildActionRecord,
  buildBanEvent,
  buildBurstActionRecord,
  buildBurstEvent,
} from './ban-records';
import { loadFail2banWatcherConfig, type Fail2banWatcherConfig } from './config';
import { type Fail2banLogEvent, parseEventLine } from './event-line';
import { createEventsTailer, type EventsTailer } from './events-tailer';

const WATCHER_NAME = 'fail2ban';
const EVENTS_FILE = 'fail2ban-events.jsonl';
const BURST_SAMPLE_SIZE = 20;

export interface Fail2banWatcherOptions {
  config?: Partial<Fail2banWatcherConfig>;
  collectorDir?: string;
  now?: () => number;
  publish?: (event: WatchdogEvent) => void;
  recordAction?: RecordFail2banAction;
  /** Test hook: a pre-built tailer (the default tails `<collectorDir>/fail2ban-events.jsonl`). */
  tailer?: EventsTailer;
}

export interface Fail2banPoller {
  poll: () => Promise<void>;
}

/**
 * Builds the poller. Each poll: report the collector's state (so a dead collector is visible, never "quiet"),
 * read the new lines, and turn every ban/unban into one watchdog event plus one `watchdog_actions` row that says
 * fail2ban did it. Past `maxIndividualPerPoll` per jail and action, the rest become ONE summary event and row, so a
 * 200-ban flood is a handful of records. The watchdog never bans anything itself.
 */
export function createFail2banPoller(options: Fail2banWatcherOptions = {}): Fail2banPoller {
  const config = { ...loadFail2banWatcherConfig(), ...options.config };
  const dir = options.collectorDir ?? loadHostCollectorDir();
  const publish = options.publish ?? emitWatchdogEvent;
  const recordAction = options.recordAction ?? recordFail2banActionInMongo;
  const tailer = options.tailer ?? createEventsTailer(path.join(dir, EVENTS_FILE));
  const now = options.now ?? Date.now;

  async function safeRecord(record: Parameters<RecordFail2banAction>[0]): Promise<void> {
    try {
      await recordAction(record);
    } catch (error) {
      logger.warn(
        { error: error instanceof Error ? error.message : String(error), actionId: record.id },
        '[watchdog:fail2ban] could not record the action row',
      );
    }
  }

  async function poll(): Promise<void> {
    const snapshot = await readCollectorFile(dir, 'fail2ban.json', now());
    if (reportCollectorProblem(WATCHER_NAME, snapshot)) {
      reportWatcherActive(
        WATCHER_NAME,
        'Following fail2ban bans and unbans from the host collector.',
      );
    }

    const events: Fail2banLogEvent[] = [];
    for (const line of await tailer.readNewLines()) {
      const parsed = parseEventLine(line);
      if (parsed) events.push(parsed);
    }

    const perGroup = new Map<string, number>();
    const bursts = new Map<string, BurstSummary>();
    for (const event of events) {
      const key = `${event.jail}|${event.action}`;
      const seen = perGroup.get(key) ?? 0;
      perGroup.set(key, seen + 1);
      if (seen < config.maxIndividualPerPoll) {
        const watchdogEvent = buildBanEvent(event, config);
        publish(watchdogEvent);
        await safeRecord(buildActionRecord(event, watchdogEvent.id));
        continue;
      }
      const burst = bursts.get(key) ?? {
        action: event.action,
        jail: event.jail,
        count: 0,
        sampleIps: [],
        firstTs: event.ts,
      };
      burst.count += 1;
      if (burst.sampleIps.length < BURST_SAMPLE_SIZE) burst.sampleIps.push(event.ip);
      bursts.set(key, burst);
    }
    for (const burst of bursts.values()) {
      const watchdogEvent = buildBurstEvent(burst);
      publish(watchdogEvent);
      await safeRecord(buildBurstActionRecord(burst, watchdogEvent.id));
    }
  }

  return { poll };
}

const runState: { timer: ReturnType<typeof setInterval> | null } = { timer: null };

/** Starts polling the host collector's events file. Starts at the END of the file: history is not news. */
export function start(options: Fail2banWatcherOptions = {}): void {
  stop();
  const config = { ...loadFail2banWatcherConfig(), ...options.config };
  const poller = createFail2banPoller(options);
  const guard = { running: false };
  const tick = (): void => {
    if (guard.running) return;
    guard.running = true;
    void poller
      .poll()
      .catch((error: unknown) => {
        logger.error(
          { error: error instanceof Error ? error.message : String(error) },
          '[watchdog:fail2ban] poll failed',
        );
      })
      .finally(() => {
        guard.running = false;
      });
  };
  tick(); // first look right away: it fixes the "start at the end" position and reports the collector state
  runState.timer = setInterval(tick, config.intervalMs);
  runState.timer.unref?.();
}

export function stop(): void {
  if (runState.timer) clearInterval(runState.timer);
  runState.timer = null;
}
