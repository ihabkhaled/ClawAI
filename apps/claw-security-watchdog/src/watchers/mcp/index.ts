import { randomUUID } from 'node:crypto';

import {
  emitWatchdogEvent,
  type WatchdogDomain,
  type WatchdogEvent,
} from '../../shared/event-bus.js';
import { reportWatcherActive, reportWatcherIdle } from '../../self-protection/watcher-reporter.js';
import { logger } from '../../shared/logger.js';
import { loadMcpWatcherConfig, type McpWatcherConfig } from './config.js';
import { detectSuspiciousArguments } from './detectors/suspicious-arguments.detector.js';
import { detectUnexpectedSource } from './detectors/unexpected-source.detector.js';
import { detectProbing } from './detectors/probing.detector.js';
import { NotWiredMcpActivitySource, type McpActivitySource } from './source.js';
import { createMcpWatcherState, type McpDetectorFinding, type McpWatcherState } from './types.js';

export type {
  McpActivityEvent,
  McpConnectionAttempt,
  McpToolInvocation,
  McpDetectorFinding,
} from './types.js';
export type { McpActivitySource } from './source.js';
export { NotWiredMcpActivitySource } from './source.js';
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
    severity: finding.severity === 'confirmed-threat' ? 'confirmed-threat' : 'suspicious',
    source: WATCHDOG_SOURCE,
    detectedAt: new Date().toISOString(),
    summary: finding.summary,
    rawEvidence: {
      detectorKind: finding.kind,
      detectorSource: finding.source,
      evidence: finding.evidence,
    },
  };
}

/** Runs one poll: pulls events, runs every detector, publishes every finding. Exported for tests. */
export async function runOnePoll(context: McpPollContext): Promise<number> {
  if (context.source instanceof NotWiredMcpActivitySource) {
    reportWatcherIdle(
      'mcp',
      'feed-not-wired',
      'No MCP activity feed is connected yet, so nothing is read.',
    );
  } else {
    reportWatcherActive('mcp', 'Reading MCP activity.');
  }
  const events = await context.source.pull();
  if (events.length === 0) return 0;

  const findings: McpDetectorFinding[] = [
    ...detectSuspiciousArguments(events),
    ...detectUnexpectedSource(events, context.state, context.config),
    ...detectProbing(events, context.state, context.config),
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
    source: options.source ?? new NotWiredMcpActivitySource(),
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
