import { randomUUID } from 'node:crypto';
import { watch, type FSWatcher } from 'node:fs';

import { emitWatchdogEvent, type WatchdogEvent } from '../../shared/event-bus.js';
import { logger } from '../../shared/logger.js';

import { parseNginxAccessLine } from './access-log-parser';
import { createDefaultCommandRunner } from './command-runner';
import { loadNginxWatcherConfig, type NginxWatcherConfig } from './config';
import { ConfigDriftDetector } from './config-drift.detector';
import { readCommittedConfigFile, readRunningConfigFile } from './config-source';
import { detectInternalPathLeak } from './internal-path-leak.detector';
import { createFileTailer, type FileTailer } from './log-tail-reader';
import { checkTlsBasics, type TlsBasicsCheckOptions } from './tls-basics.checker';
import { TrafficAnomalyDetector } from './traffic-anomaly.detector';
import type { CommandRunner, NginxFinding } from './types';

export interface NginxWatcherOptions {
  /** Injected for tests; defaults to `loadNginxWatcherConfig()`. */
  config?: NginxWatcherConfig;
  /** Injected for tests; defaults to a real `docker exec` runner. */
  run?: CommandRunner;
  /** Injected for tests; defaults to a real incremental file tailer. */
  createTailer?: (filePath: string) => FileTailer;
  /** Injected for tests; defaults to reading the real certificate file off disk. */
  readCertFile?: TlsBasicsCheckOptions['readCertFile'];
  /** Optional ASN lookup for traffic-anomaly grouping; see `traffic-anomaly.detector.ts`. */
  resolveAsn?: (remoteAddr: string) => string | null;
}

interface WatchedConfigFile {
  key: string;
  committedPath: string;
  runningPath: string;
}

interface NginxWatcherState {
  started: boolean;
  configDriftDetector: ConfigDriftDetector | undefined;
  trafficDetector: TrafficAnomalyDetector | undefined;
  tailers: Map<string, FileTailer>;
  fsWatchers: FSWatcher[];
  driftDebounceTimer: NodeJS.Timeout | undefined;
  trafficTimer: NodeJS.Timeout | undefined;
  tlsTimer: NodeJS.Timeout | undefined;
}

const state: NginxWatcherState = {
  started: false,
  configDriftDetector: undefined,
  trafficDetector: undefined,
  tailers: new Map(),
  fsWatchers: [],
  driftDebounceTimer: undefined,
  trafficTimer: undefined,
  tlsTimer: undefined,
};

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function buildEvent(finding: NginxFinding): WatchdogEvent {
  return {
    id: randomUUID(),
    domain: 'nginx',
    severity: finding.severity,
    source: finding.source,
    detectedAt: new Date().toISOString(),
    summary: finding.summary,
    rawEvidence: { kind: finding.kind, ...finding.evidence },
  };
}

function emitFinding(finding: NginxFinding | null): void {
  if (!finding) return;
  emitWatchdogEvent(buildEvent(finding));
}

function watchedConfigFiles(config: NginxWatcherConfig): WatchedConfigFile[] {
  return [
    {
      key: 'nginx.conf',
      committedPath: config.committedNginxConfPath,
      runningPath: config.runningNginxConfPath,
    },
    {
      key: 'locations.conf',
      committedPath: config.committedLocationsConfPath,
      runningPath: config.runningLocationsConfPath,
    },
  ];
}

/**
 * Diffs the committed copy of every watched nginx config file against what the running
 * container actually serves (`docs/11-runbooks/runbook-nginx-stale-config.md`), emitting a
 * finding per file that drifted or whose source could not be read this cycle.
 */
export async function runConfigDriftCheckOnce(options: NginxWatcherOptions = {}): Promise<void> {
  const config = options.config ?? loadNginxWatcherConfig();
  const run = options.run ?? createDefaultCommandRunner();
  const detector =
    state.configDriftDetector ??
    new ConfigDriftDetector({
      configDriftConfirmAfterChecks: config.configDriftConfirmAfterChecks,
    });
  state.configDriftDetector = detector;

  for (const file of watchedConfigFiles(config)) {
    const [committed, running] = await Promise.all([
      readCommittedConfigFile(file.committedPath),
      readRunningConfigFile(run, config.nginxContainerName, file.runningPath),
    ]);
    emitFinding(detector.observe(file.key, committed, running));
  }
}

/**
 * Reads whatever is new in the configured access log(s) since the last check and evaluates it
 * for traffic spikes, a high error rate from one source, and internal-only-path leaks.
 */
export async function runTrafficCheckOnce(options: NginxWatcherOptions = {}): Promise<void> {
  const config = options.config ?? loadNginxWatcherConfig();
  const createTailer = options.createTailer ?? createFileTailer;
  const trafficDetector =
    state.trafficDetector ??
    new TrafficAnomalyDetector({
      trafficWindowMs: config.trafficWindowMs,
      trafficBaselineWindowMs: config.trafficBaselineWindowMs,
      trafficSpikeAbsoluteThreshold: config.trafficSpikeAbsoluteThreshold,
      trafficSpikeMultiplier: config.trafficSpikeMultiplier,
      errorRateMinCount: config.errorRateMinCount,
      errorRateThresholdRatio: config.errorRateThresholdRatio,
      resolveAsn: options.resolveAsn,
    });
  state.trafficDetector = trafficDetector;

  for (const logPath of config.nginxAccessLogPaths) {
    const tailer = state.tailers.get(logPath) ?? createTailer(logPath);
    state.tailers.set(logPath, tailer);

    const lines = await tailer.readNewLines();
    for (const rawLine of lines) {
      if (rawLine.trim().length === 0) continue;
      const parsed = parseNginxAccessLine(rawLine);
      if (!parsed) continue;

      for (const finding of trafficDetector.observeRequest(parsed)) {
        emitFinding(finding);
      }
      emitFinding(
        detectInternalPathLeak(parsed, {
          internalOnlyPathPrefixes: config.internalOnlyPathPrefixes,
        }),
      );
    }
  }
}

/** Verifies the TLS certificate nginx's config points at is present and not expired/expiring. */
export async function runTlsCheckOnce(options: NginxWatcherOptions = {}): Promise<void> {
  const config = options.config ?? loadNginxWatcherConfig();
  const findings = await checkTlsBasics({
    tlsCertPath: config.tlsCertPath,
    tlsExpiryWarningDays: config.tlsExpiryWarningDays,
    readCertFile: options.readCertFile,
  });
  for (const finding of findings) {
    emitFinding(finding);
  }
}

function scheduleDebouncedDriftCheck(
  config: NginxWatcherConfig,
  options: NginxWatcherOptions,
): void {
  if (state.driftDebounceTimer) {
    clearTimeout(state.driftDebounceTimer);
  }
  state.driftDebounceTimer = setTimeout(() => {
    runConfigDriftCheckOnce(options).catch((error: unknown) => {
      logger.error({ error: describeError(error) }, '[watchdog:nginx] config-drift check failed');
    });
  }, config.configDriftDebounceMs);
  state.driftDebounceTimer.unref?.();
}

/**
 * Starts the nginx watcher: watches the committed config files for changes (debounced drift
 * check on every change, plus one immediate check at startup so drift already present is caught
 * without waiting for an edit), and runs the traffic and TLS checks on their own intervals.
 * No-op if already running.
 */
export function start(options: NginxWatcherOptions = {}): void {
  if (state.started) {
    return;
  }
  state.started = true;

  const config = options.config ?? loadNginxWatcherConfig();
  state.configDriftDetector = new ConfigDriftDetector({
    configDriftConfirmAfterChecks: config.configDriftConfirmAfterChecks,
  });
  state.trafficDetector = new TrafficAnomalyDetector({
    trafficWindowMs: config.trafficWindowMs,
    trafficBaselineWindowMs: config.trafficBaselineWindowMs,
    trafficSpikeAbsoluteThreshold: config.trafficSpikeAbsoluteThreshold,
    trafficSpikeMultiplier: config.trafficSpikeMultiplier,
    errorRateMinCount: config.errorRateMinCount,
    errorRateThresholdRatio: config.errorRateThresholdRatio,
    resolveAsn: options.resolveAsn,
  });
  state.tailers = new Map();

  for (const watchedPath of [config.committedNginxConfPath, config.committedLocationsConfPath]) {
    try {
      // `watchedPath` is always one of this watcher's own config paths (env-var/fixed, see
      // `config.ts`) — never a user/network path.
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      const watcher = watch(watchedPath, () => {
        scheduleDebouncedDriftCheck(config, options);
      });
      watcher.on('error', (error: unknown) => {
        logger.warn(
          { error: describeError(error), path: watchedPath },
          '[watchdog:nginx] config file watch error',
        );
      });
      state.fsWatchers.push(watcher);
    } catch (error) {
      logger.warn(
        { error: describeError(error), path: watchedPath },
        '[watchdog:nginx] could not watch committed config file; drift on this file is only caught by restart',
      );
    }
  }

  runConfigDriftCheckOnce(options).catch((error: unknown) => {
    logger.error(
      { error: describeError(error) },
      '[watchdog:nginx] initial config-drift check failed',
    );
  });

  state.trafficTimer = setInterval(() => {
    runTrafficCheckOnce(options).catch((error: unknown) => {
      logger.error({ error: describeError(error) }, '[watchdog:nginx] traffic check failed');
    });
  }, config.trafficCheckIntervalMs);
  state.trafficTimer.unref?.();

  state.tlsTimer = setInterval(() => {
    runTlsCheckOnce(options).catch((error: unknown) => {
      logger.error({ error: describeError(error) }, '[watchdog:nginx] TLS check failed');
    });
  }, config.tlsCheckIntervalMs);
  state.tlsTimer.unref?.();

  runTlsCheckOnce(options).catch((error: unknown) => {
    logger.error({ error: describeError(error) }, '[watchdog:nginx] initial TLS check failed');
  });
}

/** Stops every timer and file watcher and resets all detector state. */
export function stop(): void {
  for (const watcher of state.fsWatchers) {
    watcher.close();
  }
  state.fsWatchers = [];

  if (state.driftDebounceTimer) {
    clearTimeout(state.driftDebounceTimer);
    state.driftDebounceTimer = undefined;
  }
  if (state.trafficTimer) {
    clearInterval(state.trafficTimer);
    state.trafficTimer = undefined;
  }
  if (state.tlsTimer) {
    clearInterval(state.tlsTimer);
    state.tlsTimer = undefined;
  }

  state.configDriftDetector = undefined;
  state.trafficDetector = undefined;
  state.tailers = new Map();
  state.started = false;
}
