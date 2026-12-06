import { emitWatchdogEvent, type WatchdogEvent } from '../../shared/event-bus';
import { logger } from '../../shared/logger';
import { reportWatcherActive, reportWatcherIdle } from '../../self-protection/watcher-reporter';
import { RestartTracker, RollingBaseline } from './baseline';
import { loadContainerWatcherConfig, type ContainerWatcherConfig } from './config';
import {
  detectCrashLoop,
  detectResourceSpike,
  detectRootProcess,
  detectUnknownContainer,
} from './detectors';
import type { ContainerFinding, ContainerInspector, ContainerSummary } from './types';

type EmitFn = (event: WatchdogEvent) => void;

export interface ContainerWatcherDeps {
  inspector: ContainerInspector;
  /** Overrides merged onto `loadContainerWatcherConfig()`. */
  config?: Partial<ContainerWatcherConfig>;
  /** Defaults to `emitWatchdogEvent`; tests inject a spy instead. */
  emit?: EmitFn;
  /** Defaults to `Date.now`; tests inject a deterministic clock. */
  now?: () => number;
  /** Defaults to `crypto.randomUUID`; tests inject a deterministic id generator. */
  generateId?: () => string;
}

/**
 * Polls Docker for container health/security anomalies and emits a
 * `WatchdogEvent` (domain `'container'`) for each real one found.
 *
 * One instance owns all per-container bookkeeping across polls: restart
 * windows (crash-loop), resource baselines (spike detection), and which
 * anomaly kinds are already active per container — a sustained anomaly
 * (e.g. a container stuck running as root) is reported once when it
 * *starts*, not again on every single poll while it persists.
 */
export class ContainerWatcher {
  private readonly inspector: ContainerInspector;
  private readonly config: ContainerWatcherConfig;
  private readonly emit: EmitFn;
  private readonly now: () => number;
  private readonly generateId: () => string;

  private readonly restartTracker = new RestartTracker();
  private readonly cpuBaselines = new Map<string, RollingBaseline>();
  private readonly memBaselines = new Map<string, RollingBaseline>();
  /** containerId -> finding kinds active as of the last poll. */
  private readonly activeFindingKinds = new Map<string, Set<string>>();

  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  private pollFailureReported = false;

  constructor(deps: ContainerWatcherDeps) {
    this.inspector = deps.inspector;
    this.config = { ...loadContainerWatcherConfig(), ...deps.config };
    this.emit = deps.emit ?? emitWatchdogEvent;
    this.now = deps.now ?? Date.now;
    this.generateId = deps.generateId ?? (() => globalThis.crypto.randomUUID());
  }

  /** Starts polling at `config.pollIntervalMs`. Safe to call more than once (no-op if already started). */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.poll().catch((error: unknown) => this.reportPollFailure(error));
    }, this.config.pollIntervalMs);
  }

  /** A poll that cannot reach Docker (no CLI or socket in this container) is logged once, then quiet until it works again. */
  private reportPollFailure(error: unknown): void {
    if (this.pollFailureReported) return;
    this.pollFailureReported = true;
    logger.warn(
      { error: error instanceof Error ? error.message : String(error) },
      'container watcher cannot poll Docker; staying idle until it can',
    );
  }

  /** Stops polling. Safe to call even if never started. */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Runs one poll cycle: inspects every container, evaluates every
   * detector, emits a `WatchdogEvent` for each newly-active finding, and
   * returns the findings emitted this cycle (mainly for tests). Overlapping
   * calls are ignored — a slow `docker` call should never pile up pollers.
   */
  async poll(): Promise<ContainerFinding[]> {
    if (this.polling) return [];
    this.polling = true;
    try {
      const containers = await this.listContainersReporting();
      this.pollFailureReported = false;
      const now = this.now();
      const seenIds = new Set<string>();
      const findings: ContainerFinding[] = [];

      for (const container of containers) {
        seenIds.add(container.id);
        findings.push(...this.evaluateContainer(container, now));
      }

      this.forgetMissingContainers(seenIds);

      for (const finding of findings) {
        this.emit(this.toWatchdogEvent(finding, now));
      }
      return findings;
    } finally {
      this.polling = false;
    }
  }

  /** Lists containers and tells the heartbeat registry whether Docker could be reached. */
  private async listContainersReporting(): Promise<ContainerSummary[]> {
    try {
      const containers = await this.inspector.listContainers();
      reportWatcherActive('container', 'Docker is reachable and containers are being inspected.');
      return containers;
    } catch (error) {
      reportWatcherIdle(
        'container',
        'docker-unreachable',
        'Docker is not reachable from the watchdog, so containers are not inspected.',
      );
      throw error;
    }
  }

  private evaluateContainer(container: ContainerSummary, now: number): ContainerFinding[] {
    const restartsInWindow = this.restartTracker.recordAndCountInWindow(
      container.id,
      container.restartCount,
      now,
      this.config.crashLoopWindowMs,
    );

    const candidates: Array<ContainerFinding | null> = [
      detectUnknownContainer(container, this.config.knownComposeServices),
      detectRootProcess(
        container,
        this.config.backendComposeServices,
        this.config.rootAllowedComposeServices,
      ),
      detectCrashLoop(container, restartsInWindow, this.config.crashLoopRestartThreshold),
      this.evaluateResourceSpike(container),
    ];

    const previouslyActive = this.activeFindingKinds.get(container.id) ?? new Set<string>();
    const stillActive = new Set<string>();
    const newlyActive: ContainerFinding[] = [];

    for (const finding of candidates) {
      if (!finding) continue;
      stillActive.add(finding.kind);
      if (!previouslyActive.has(finding.kind)) {
        newlyActive.push(finding);
      }
    }
    this.activeFindingKinds.set(container.id, stillActive);

    return newlyActive;
  }

  private evaluateResourceSpike(container: ContainerSummary): ContainerFinding | null {
    const cpuBaseline = this.getOrCreateBaseline(this.cpuBaselines, container.id);
    const memBaseline = this.getOrCreateBaseline(this.memBaselines, container.id);

    const finding = detectResourceSpike(
      container,
      [
        {
          metric: 'cpu',
          current: container.cpuPercent,
          mean: cpuBaseline.mean,
          stddev: cpuBaseline.stddev,
          sampleCount: cpuBaseline.sampleCount,
        },
        {
          metric: 'memory',
          current: container.memUsageBytes,
          mean: memBaseline.mean,
          stddev: memBaseline.stddev,
          sampleCount: memBaseline.sampleCount,
        },
      ],
      this.config,
    );

    // Feed the baseline *after* evaluating against it, so the current
    // (possibly anomalous) reading cannot raise its own bar before it is judged.
    cpuBaseline.record(container.cpuPercent);
    memBaseline.record(container.memUsageBytes);

    return finding;
  }

  private getOrCreateBaseline(
    map: Map<string, RollingBaseline>,
    containerId: string,
  ): RollingBaseline {
    let baseline = map.get(containerId);
    if (!baseline) {
      baseline = new RollingBaseline(this.config.resourceBaselineMaxSamples);
      map.set(containerId, baseline);
    }
    return baseline;
  }

  /** Drops all bookkeeping for a container that disappeared (removed, or recreated under a new ID). */
  private forgetMissingContainers(seenIds: Set<string>): void {
    for (const containerId of [...this.activeFindingKinds.keys()]) {
      if (seenIds.has(containerId)) continue;
      this.activeFindingKinds.delete(containerId);
      this.cpuBaselines.delete(containerId);
      this.memBaselines.delete(containerId);
      this.restartTracker.forget(containerId);
    }
  }

  private toWatchdogEvent(finding: ContainerFinding, now: number): WatchdogEvent {
    return {
      id: this.generateId(),
      domain: 'container',
      severity: finding.severity,
      source: finding.containerName,
      detectedAt: new Date(now).toISOString(),
      summary: finding.summary,
      rawEvidence: {
        kind: finding.kind,
        composeService: finding.composeService,
        containerId: finding.containerId,
        evidence: finding.evidence,
      },
    };
  }
}
