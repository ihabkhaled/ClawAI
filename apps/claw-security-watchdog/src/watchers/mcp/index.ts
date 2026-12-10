import { randomUUID } from 'node:crypto';

import {
  emitWatchdogEvent,
  type WatchdogDomain,
  type WatchdogEvent,
} from '../../shared/event-bus.js';
import {
  reportWatcherActive,
  reportWatcherIdle,
  type WatcherIdleReason,
} from '../../self-protection/watcher-reporter.js';
import { logger } from '../../shared/logger.js';
import { loadMcpFeedConfig, loadMcpWatcherConfig, type McpWatcherConfig } from './config.js';
import { detectSuspiciousArguments } from './detectors/suspicious-arguments.detector.js';
import { detectUnexpectedSource } from './detectors/unexpected-source.detector.js';
import { detectProbing } from './detectors/probing.detector.js';
import { MongoMcpCursorStore } from './feed/cursor-store.js';
import { HttpMcpActivitySource } from './feed/feed-client.js';
import { detectDeniedBurst } from './detectors/denied-burst.detector.js';
import { detectServerRegistration } from './detectors/server-registration.detector.js';
import { detectToolCallSpike } from './detectors/tool-call-spike.detector.js';
import {
  McpFeedUnreachableError,
  NotWiredMcpActivitySource,
  type McpActivitySource,
} from './source.js';
import {
  createMcpWatcherState,
  type McpActivityEvent,
  type McpDetectorFinding,
  type McpWatcherState,
} from './types.js';

export type {
  McpActivityEvent,
  McpServerRegistration,
  McpConnectionAttempt,
  McpToolInvocation,
  McpDetectorFinding,
} from './types.js';
export type { McpActivitySource } from './source.js';
export { McpFeedUnreachableError, NotWiredMcpActivitySource } from './source.js';
export type { McpWatcherConfig } from './config.js';

const WATCHDOG_DOMAIN: WatchdogDomain = 'mcp';
const WATCHDOG_SOURCE = 'claw-security-watchdog/watchers/mcp';

export interface McpWatcherOptions {
  /** Where to pull activity from. Defaults to `NotWiredMcpActivitySource` (see source.ts). */
  source?: McpActivitySource;
  /** Overrides on top of `loadMcpWatcherConfig()`. */
  config?: Partial<McpWatcherConfig>;
  /** Overrides how a finding is published. Defaults to `emitWatchdogEvent`. Test hook. */
  publish?: (event: WatchdogEvent) => void;
}

/** Everything one poll needs. Exported so tests can drive `runOnePoll` directly with a fake source. */
export interface McpPollContext {
  source: McpActivitySource;
  config: McpWatcherConfig;
  publish: (event: WatchdogEvent) => void;
  state: McpWatcherState;
}

/** Holds the interval handle for the currently running watcher, if any. A plain mutable box so the
 * module avoids a module-scoped `let` (forbidden by this service's eslint config). */
const runningTimer: { current: ReturnType<typeof setInterval> | null } = { current: null };

function findingToWatchdogEvent(finding: McpDetectorFinding): WatchdogEvent {
  return {
    id: randomUUID(),
    domain: WATCHDOG_DOMAIN,
    severity: finding.severity,
    source: WATCHDOG_SOURCE,
    detectedAt: new Date().toISOString(),
    summary: finding.summary,
    rawEvidence: {
      kind: finding.kind,
      detectorKind: finding.kind,
      detectorSource: finding.source,
      ...(finding.outcome === undefined ? {} : { outcome: finding.outcome }),
      evidence: finding.evidence,
    },
  };
}

/** `feed-unreachable` is declared in the watcher-reporter union by the lead; see the feed doc. */
const FEED_UNREACHABLE = 'feed-unreachable' as unknown as WatcherIdleReason;

/** The source for this process: the live feed when both URL and token are set, else the empty one. */
function buildSource(): McpActivitySource {
  const feed = loadMcpFeedConfig();
  if (feed.url === null || feed.token === null) return new NotWiredMcpActivitySource();
  return new HttpMcpActivitySource({
    feed: { ...feed, url: feed.url, token: feed.token },
    cursorStore: new MongoMcpCursorStore(),
  });
}

/** Runs one poll: pulls events, runs every detector, publishes every finding. Exported for tests. */
export async function runOnePoll(context: McpPollContext): Promise<number> {
  let events: McpActivityEvent[];
  try {
    events = await context.source.pull();
  } catch (error) {
    if (!(error instanceof McpFeedUnreachableError)) throw error;
    reportWatcherIdle(
      'mcp',
      FEED_UNREACHABLE,
      `The MCP activity feed cannot be read: ${error.message}.`,
    );
    return 0;
  }
  if (context.source instanceof NotWiredMcpActivitySource) {
    reportWatcherIdle(
      'mcp',
      'feed-not-wired',
      'The MCP activity feed is not configured (WATCHDOG_MCP_FEED_URL), so nothing is read.',
    );
  } else {
    reportWatcherActive('mcp', 'Reading MCP activity.');
  }
  if (events.length === 0) return 0;

  const findings: McpDetectorFinding[] = [
    ...detectSuspiciousArguments(events),
    ...detectUnexpectedSource(events, context.state, context.config),
    ...detectProbing(events, context.state, context.config),
    ...detectToolCallSpike(events, context.state, context.config),
    ...detectDeniedBurst(events, context.state, context.config),
    ...detectServerRegistration(events, context.state, context.config),
  ];

  for (const finding of findings) {
    context.publish(findingToWatchdogEvent(finding));
  }
  return findings.length;
}

/**
 * Starts the MCP activity watcher: polls the configured (or default, currently unwired) source on
 * an interval and emits a `WatchdogEvent` (domain `'mcp'`) for every anomaly a detector finds.
 * Calling `start()` while already running stops the previous run first.
 */
export function start(options: McpWatcherOptions = {}): void {
  if (runningTimer.current !== null) stop();

  const config: McpWatcherConfig = { ...loadMcpWatcherConfig(), ...options.config };
  const context: McpPollContext = {
    source: options.source ?? buildSource(),
    config,
    publish: options.publish ?? emitWatchdogEvent,
    state: createMcpWatcherState(),
  };
  /** Guards against two polls overlapping if a pull ever takes longer than the interval. */
  const pollGuard: { polling: boolean } = { polling: false };

  runningTimer.current = setInterval((): void => {
    if (pollGuard.polling) return;
    pollGuard.polling = true;
    void runOnePoll(context)
      .catch((error: unknown): void => {
        // A broken source must never crash the watcher loop; the next poll just tries again.
        logger.warn(
          { watcher: 'mcp', error: error instanceof Error ? error.message : String(error) },
          'mcp watcher poll failed',
        );
      })
      .finally((): void => {
        pollGuard.polling = false;
      });
  }, config.pollIntervalMs);
}

/** Stops the watcher started by `start()`. Safe to call when not running. */
export function stop(): void {
  if (runningTimer.current === null) return;
  clearInterval(runningTimer.current);
  runningTimer.current = null;
}
