import { emitWatchdogEvent, type WatchdogEvent } from '../../shared/event-bus';
import { logger } from '../../shared/logger';
import { reportWatcherActive } from '../../self-protection/watcher-reporter';
import { readCollectorFile, reportCollectorProblem } from '../host/collector-reader';
import { RestartTracker } from './baseline';
import { loadContainerWatcherConfig, type ContainerWatcherConfig } from './config';
import { detectContainerFindings } from './detectors';
import { isRecreateTempName, parseDockerSnapshot } from './docker-snapshot';
import type { ContainerFinding, ContainerSummary } from './types';

type EmitFn = (event: WatchdogEvent) => void;

export const CONTAINER_WATCHER_NAME = 'container';

export interface ContainerWatcherDeps {
  /** Overrides merged onto `loadContainerWatcherConfig()` (tests point `collectorDir` at a tmp dir). */
  config?: Partial<ContainerWatcherConfig>;
  emit?: EmitFn;
  now?: () => number;
  generateId?: () => string;
}

interface SeenContainer {
  id: string;
  composeService: string;
  /** True once this name was seen running. A container never seen running is not "missing" when it goes. */
  wasRunning: boolean;
  /** Consecutive new snapshots this container name was absent from. */
  missingStreak: number;
}

/**
 * Reads `docker.json` (written by the root host collector; this service never touches the docker
 * socket) and emits a `WatchdogEvent` (domain `container`) for each newly-active finding. A stale,
 * missing or unreadable snapshot makes the watcher idle with a reason: it never claims "all fine"
 * while blind. A sustained anomaly is reported once when it starts, again only after it cleared.
 */
export class ContainerWatcher {
  private readonly config: ContainerWatcherConfig;
  private readonly emit: EmitFn;
  private readonly now: () => number;
  private readonly generateId: () => string;

  private readonly restartTracker = new RestartTracker();
  /** container name -> finding keys active as of the last new snapshot. */
  private readonly activeKeys = new Map<string, Set<string>>();
  private readonly seen = new Map<string, SeenContainer>();
  private lastCollectedAt: string | null = null;

  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;

  constructor(deps: ContainerWatcherDeps = {}) {
    this.config = { ...loadContainerWatcherConfig(), ...deps.config };
    this.emit = deps.emit ?? emitWatchdogEvent;
    this.now = deps.now ?? Date.now;
    this.generateId = deps.generateId ?? (() => globalThis.crypto.randomUUID());
  }

  start(): void {
    if (this.timer) return;
    const run = (): void => {
      this.poll().catch((error: unknown) => {
        logger.warn(
          { error: error instanceof Error ? error.message : String(error) },
          'container watcher poll failed',
        );
      });
    };
    run();
    this.timer = setInterval(run, this.config.pollIntervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** One poll cycle; returns the findings emitted this cycle. Overlapping calls are ignored. */
  async poll(): Promise<ContainerFinding[]> {
    if (this.polling) return [];
    this.polling = true;
    try {
      const nowMs = this.now();
      const result = await readCollectorFile(this.config.collectorDir, 'docker.json', nowMs);
      if (!reportCollectorProblem(CONTAINER_WATCHER_NAME, result) || result.status !== 'ok') {
        return [];
      }
      reportWatcherActive(CONTAINER_WATCHER_NAME, 'docker.json from the host collector is fresh.');
      // The same snapshot read twice must not double count restarts or missing streaks.
      if (result.collectedAt === this.lastCollectedAt) return [];
      this.lastCollectedAt = result.collectedAt;

      const containers = parseDockerSnapshot(result.data, this.config.knownComposeServices);
      const findings = this.evaluate(containers, nowMs);
      for (const entry of findings) this.emit(this.toWatchdogEvent(entry, nowMs));
      return findings;
    } finally {
      this.polling = false;
    }
  }

  private evaluate(containers: readonly ContainerSummary[], nowMs: number): ContainerFinding[] {
    const emitted: ContainerFinding[] = [];
    const present = new Set<string>();

    for (const container of containers) {
      present.add(container.name);
      this.seen.set(container.name, {
        id: container.id,
        composeService: container.composeService,
        wasRunning:
          container.state === 'running' || (this.seen.get(container.name)?.wasRunning ?? false),
        missingStreak: 0,
      });
      const restartsInWindow = this.restartTracker.recordAndCountInWindow(
        container.id,
        container.restartCount,
        nowMs,
        this.config.crashLoopWindowMs,
      );
      emitted.push(
        ...this.onlyNew(
          container.name,
          detectContainerFindings(container, restartsInWindow, this.config),
        ),
      );
    }

    for (const [name, entry] of this.seen) {
      if (present.has(name)) continue;
      entry.missingStreak += 1;
      this.restartTracker.forget(entry.id);
      const gone =
        entry.wasRunning &&
        entry.missingStreak >= this.config.missingSnapshotsThreshold &&
        // A recreate temp name disappears because compose renames it, not because it died.
        !isRecreateTempName(name) &&
        this.config.knownComposeServices.has(entry.composeService)
          ? [this.missingFinding(name, entry)]
          : [];
      emitted.push(...this.onlyNew(name, gone));
    }
    return emitted;
  }

  /** Keeps only findings not already active for this container; remembers the current set. */
  private onlyNew(name: string, current: readonly ContainerFinding[]): ContainerFinding[] {
    const previous = this.activeKeys.get(name) ?? new Set<string>();
    this.activeKeys.set(name, new Set(current.map((entry) => entry.dedupeKey)));
    return current.filter((entry) => !previous.has(entry.dedupeKey));
  }

  private missingFinding(name: string, entry: SeenContainer): ContainerFinding {
    return {
      kind: 'container-missing',
      severity: 'suspicious',
      containerId: entry.id,
      containerName: name,
      composeService: entry.composeService,
      dedupeKey: 'container-missing',
      summary: `Container "${name}" (service "${entry.composeService}") disappeared from the host snapshot.`,
      evidence: { missingSnapshots: entry.missingStreak },
    };
  }

  private toWatchdogEvent(entry: ContainerFinding, nowMs: number): WatchdogEvent {
    return {
      id: this.generateId(),
      domain: 'container',
      severity: entry.severity,
      source: entry.containerName,
      detectedAt: new Date(nowMs).toISOString(),
      summary: entry.summary,
      rawEvidence: {
        kind: entry.kind,
        composeService: entry.composeService,
        containerId: entry.containerId,
        evidence: entry.evidence,
      },
    };
  }
}
