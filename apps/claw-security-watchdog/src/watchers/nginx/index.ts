import { randomUUID } from 'node:crypto';
import { watch, type FSWatcher } from 'node:fs';
import { access } from 'node:fs/promises';

import { emitWatchdogEvent, type WatchdogEvent } from '../../shared/event-bus.js';
import { logger } from '../../shared/logger.js';
import { reportWatcherActive, reportWatcherIdle } from '../../self-protection/watcher-reporter';

import { loadLogWatcherConfig } from '../log/config';
import { SourceSuccessMemory } from '../log/detectors/source-success.memory';
import { parseNginxAccessLine } from './access-log-parser';
import { loadNginxWatcherConfig, type NginxWatcherConfig } from './config';
import { ConfigDriftDetector } from './config-drift.detector';
import { readCommittedConfigFile, readRunningConfigFile } from './config-source';
import { FindingDedupe } from './finding-dedupe';
import { detectInternalPathLeak } from './internal-path-leak.detector';
import { createFileTailer, type FileTailer } from './log-tail-reader';
import { checkTlsBasics, type TlsBasicsCheckOptions } from './tls-basics.checker';
import { TrafficAnomalyDetector } from './traffic-anomaly.detector';
import type { NginxFinding } from './types';

/** Name the drift check reports its status under. */
const DRIFT_STATUS_NAME = 'nginx.config-drift';

/** Name this watcher reports under in the heartbeat registry (one of `expectedWatchers`). */
const WATCHER_NAME = 'nginx';

/** Structural subset of the heartbeat registry's `setStatus`, so it can be wired later. */
export interface WatcherStatusSink {
  setStatus(
    name: string,
    status: { state: 'ok' | 'idle' | 'degraded'; reason: string; message: string },
  ): void;
}

/**
 * Adapts the local status vocabulary to the real heartbeat reporter: ok becomes active, idle and
 * degraded become idle (with the reason). Only a status reported under the watcher's own name
 * reaches the registry; a sub-check's status (the drift check) is a detail of one check and must
 * not flip the whole watcher's state, so it is only logged.
 */
export function createReporterStatusSink(): WatcherStatusSink {
  return {
    setStatus(name, status) {
      if (name !== WATCHER_NAME) {
        logger.debug({ check: name, ...status }, '[watchdog:nginx] sub-check status');
        return;
      }
      if (status.state === 'ok') {
        reportWatcherActive(WATCHER_NAME, status.message);
      } else {
        reportWatcherIdle(WATCHER_NAME, 'source-not-configured', status.message);
      }
    },
  };
}

export interface NginxWatcherOptions {
  /** Injected for tests; defaults to `loadNginxWatcherConfig()`. */
  config?: NginxWatcherConfig;
  /** Receives the drift check's idle/ok status; wired to the heartbeat registry by the caller. */
  statusSink?: WatcherStatusSink;
  /** Injected for tests; defaults to `Date.now`. */
  now?: () => number;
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
  runningPath: string | null;
}

interface NginxWatcherState {
  started: boolean;
  dedupe: FindingDedupe;
  configDriftDetector: ConfigDriftDetector | undefined;
  trafficDetector: TrafficAnomalyDetector | undefined;
  successes: SourceSuccessMemory;
  tailers: Map<string, FileTailer>;
  fsWatchers: FSWatcher[];
  driftDebounceTimer: NodeJS.Timeout | undefined;
  trafficTimer: NodeJS.Timeout | undefined;
  tlsTimer: NodeJS.Timeout | undefined;
}

const state: NginxWatcherState = {
  started: false,
  dedupe: new FindingDedupe(),
  configDriftDetector: undefined,
  trafficDetector: undefined,
  successes: new SourceSuccessMemory(loadLogWatcherConfig()),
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
    rawEvidence: {
      ...finding.evidence,
      kind: finding.kind,
      ...(finding.outcome === undefined ? {} : { outcome: finding.outcome }),
      // Where every reader of an alert looks for it.
      ...(finding.priorSuccess === undefined
        ? {}
        : { evidence: { priorSuccess: finding.priorSuccess } }),
    },
  };
}

function emitFinding(finding: NginxFinding | null): void {
  if (!finding) return;
  emitWatchdogEvent(buildEvent(finding));
}

/** Emits a finding only when its condition changed or the 6 h re-emit window has passed. */
function emitDeduped(key: string, finding: NginxFinding | null, nowMs: number): void {
  if (!finding) {
    state.dedupe.clear(key);
    return;
  }
  if (state.dedupe.shouldEmit(key, finding, nowMs)) {
    emitFinding(finding);
  }
}

async function isReadable(filePath: string): Promise<boolean> {
  try {
    // Paths are this watcher's own config values (config.ts), never user or network input.
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

/** The first missing read-only input (`access-log`, `config`, `cert`), or null when all exist. */
async function findMissingInput(
  config: NginxWatcherConfig,
  options: NginxWatcherOptions,
): Promise<string | null> {
  const logReadable = await Promise.all(config.nginxAccessLogPaths.map(isReadable));
  if (!logReadable.some(Boolean)) return 'access-log';
  const configReadable = await Promise.all(
    [config.committedNginxConfPath, config.committedLocationsConfPath].map(isReadable),
  );
  if (!configReadable.every(Boolean)) return 'config';
  if (options.readCertFile) {
    try {
      await options.readCertFile(config.tlsCertPath);
      return null;
    } catch {
      return 'cert';
    }
  }
  return (await isReadable(config.tlsCertPath)) ? null : 'cert';
}

/**
 * Tells the heartbeat registry, on every pass, that the watcher is alive: active when its inputs
 * (access log, committed config, certificate, all read from files) are readable, idle with the
 * missing input otherwise. Never throws.
 */
export async function reportNginxHeartbeat(
  config: NginxWatcherConfig,
  options: NginxWatcherOptions = {},
): Promise<void> {
  try {
    if (config.nginxAccessLogPaths.length === 0) {
      reportWatcherIdle(
        WATCHER_NAME,
        'source-not-configured',
        'No nginx access log is configured, so traffic is not watched.',
      );
      return;
    }
    const missing = await findMissingInput(config, options);
    if (missing === null) {
      reportWatcherActive(
        WATCHER_NAME,
        'The nginx watcher is reading the access log, config and certificate.',
      );
    } else {
      reportWatcherIdle(
        WATCHER_NAME,
        `input-missing:${missing}`,
        `The nginx watcher cannot read its ${missing} file; mount it read-only into the watchdog.`,
      );
    }
  } catch (error) {
    logger.warn({ error: describeError(error) }, '[watchdog:nginx] heartbeat report failed');
  }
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
  const statusSink = options.statusSink ?? createReporterStatusSink();
  const nowMs = (options.now ?? Date.now)();
  const detector =
    state.configDriftDetector ??
    new ConfigDriftDetector({
      configDriftConfirmAfterChecks: config.configDriftConfirmAfterChecks,
    });
  state.configDriftDetector = detector;

  let checked = 0;
  for (const file of watchedConfigFiles(config)) {
    if (file.runningPath === null) continue;
    checked += 1;
    const [committed, running] = await Promise.all([
      readCommittedConfigFile(file.committedPath),
      readRunningConfigFile(file.runningPath),
    ]);
    emitDeduped(`config:${file.key}`, detector.observe(file.key, committed, running), nowMs);
  }

  if (checked === 0) {
    // No running-side source: the files are bind-mounted from the same place, so a diff would
    // only ever compare a file with itself or fabricate drift. Say so once instead.
    statusSink.setStatus(DRIFT_STATUS_NAME, {
      state: 'idle',
      reason: 'running-config-source-not-configured',
      message:
        'No running-side nginx config source is configured (WATCHDOG_NGINX_RUNNING_CONFIG_DIR); config drift is not checked',
    });
  } else {
    statusSink.setStatus(DRIFT_STATUS_NAME, {
      state: 'ok',
      reason: 'checked',
      message: `Compared ${checked} nginx config file(s) against the running copy`,
    });
  }
  await reportNginxHeartbeat(config, options);
}

/** A backlog is worked off in batches; past this many, the rest waits for the next check. */
const MAX_BATCHES_PER_CHECK = 256;

function inspectAccessLine(
  rawLine: string,
  config: NginxWatcherConfig,
  trafficDetector: TrafficAnomalyDetector,
): void {
  if (rawLine.trim().length === 0) return;
  const parsed = parseNginxAccessLine(rawLine);
  if (!parsed) return;

  // Read before this line is remembered: whether the address had been let in EARLIER.
  const priorSuccess = state.successes.of(parsed.remoteAddr);
  state.successes.observe(parsed, parsed.time?.getTime() ?? Date.now());
  const leak = detectInternalPathLeak(parsed, {
    internalOnlyPathPrefixes: config.internalOnlyPathPrefixes,
  });
  for (const finding of [...trafficDetector.observeRequest(parsed), ...(leak ? [leak] : [])]) {
    emitFinding({ ...finding, priorSuccess });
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

    for (let batch = 0; batch < MAX_BATCHES_PER_CHECK; batch += 1) {
      for (const rawLine of await tailer.readNewLines()) {
        inspectAccessLine(rawLine, config, trafficDetector);
      }
      if (tailer.hasMore?.() !== true) break;
    }
  }
  await reportNginxHeartbeat(config, options);
}

/** Verifies the TLS certificate nginx's config points at is present and not expired/expiring. */
export async function runTlsCheckOnce(options: NginxWatcherOptions = {}): Promise<void> {
  const config = options.config ?? loadNginxWatcherConfig();
  const findings = await checkTlsBasics({
    tlsCertPath: config.tlsCertPath,
    tlsExpiryWarningDays: config.tlsExpiryWarningDays,
    readCertFile: options.readCertFile,
  });
  const nowMs = (options.now ?? Date.now)();
  // The checker yields at most one finding per run, so one dedupe key covers the certificate.
  emitDeduped('tls', findings[0] ?? null, nowMs);
  await reportNginxHeartbeat(config, options);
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
  state.dedupe = new FindingDedupe();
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
  state.successes = new SourceSuccessMemory(loadLogWatcherConfig());
  state.dedupe = new FindingDedupe();
  for (const tailer of state.tailers.values()) void tailer.close?.();
  state.tailers = new Map();
  state.started = false;
}
