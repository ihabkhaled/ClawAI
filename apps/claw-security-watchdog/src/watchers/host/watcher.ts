import { emitWatchdogEvent, type WatchdogEvent } from '../../shared/event-bus';
import { logger } from '../../shared/logger';
import { reportWatcherActive } from '../../self-protection/watcher-reporter';
import { readCollectorFile, reportCollectorProblem } from './collector-reader';
import { loadHostWatcherConfig, type HostWatcherConfig } from './config';
import { detectHostFindings, loginKey } from './detectors';
import { InMemoryLoginBaselineStore, type LoginBaselineStore } from './login-baseline';
import { parseHostSnapshot } from './parse';
import type { HostFinding } from './types';

type EmitFn = (event: WatchdogEvent) => void;

/**
 * The event domain host-health events use. `WatchdogDomain` has no `host` member and this
 * watcher does not own that type, so host events ride on the `container` domain (the host runs
 * the containers) with `source: 'host'` and `rawEvidence.kind` starting `host-`.
 */
export const HOST_EVENT_DOMAIN = 'container';
export const HOST_EVENT_SOURCE = 'host';
export const HOST_WATCHER_NAME = 'host';

export interface HostWatcherDeps {
  config?: Partial<HostWatcherConfig>;
  emit?: EmitFn;
  now?: () => number;
  generateId?: () => string;
  loginBaseline?: LoginBaselineStore;
}

/**
 * Reads `host.json` from the host collector and reports disk, memory, load, failed units,
 * reboot/update state and new ssh login sources. Edge-triggered: a condition is reported when it
 * starts and again only after it cleared and came back.
 */
export class HostWatcher {
  private readonly config: HostWatcherConfig;
  private readonly emit: EmitFn;
  private readonly now: () => number;
  private readonly generateId: () => string;
  private readonly baseline: LoginBaselineStore;

  private readonly activeKeys = new Set<string>();
  private knownLogins: Set<string> | null = null;
  private lastCollectedAt: string | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;

  constructor(deps: HostWatcherDeps = {}) {
    this.config = { ...loadHostWatcherConfig(), ...deps.config };
    this.emit = deps.emit ?? emitWatchdogEvent;
    this.now = deps.now ?? Date.now;
    this.generateId = deps.generateId ?? (() => globalThis.crypto.randomUUID());
    this.baseline = deps.loginBaseline ?? new InMemoryLoginBaselineStore();
  }

  start(): void {
    if (this.timer) return;
    const run = (): void => {
      this.poll().catch((error: unknown) => {
        logger.warn(
          { error: error instanceof Error ? error.message : String(error) },
          'host watcher poll failed',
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

  /** One poll; returns the findings emitted this cycle. */
  async poll(): Promise<HostFinding[]> {
    if (this.polling) return [];
    this.polling = true;
    try {
      const nowMs = this.now();
      const result = await readCollectorFile(this.config.collectorDir, 'host.json', nowMs);
      if (!reportCollectorProblem(HOST_WATCHER_NAME, result) || result.status !== 'ok') return [];
      reportWatcherActive(HOST_WATCHER_NAME, 'host.json from the host collector is fresh.');
      if (result.collectedAt === this.lastCollectedAt) return [];
      this.lastCollectedAt = result.collectedAt;

      const snapshot = parseHostSnapshot(result.data);
      const known = await this.ensureKnownLogins(snapshot.loggedInUsers);
      const findings = detectHostFindings(snapshot, this.config, known);

      const nextActive = new Set(findings.map((finding) => finding.dedupeKey));
      const fresh = findings.filter((finding) => !this.activeKeys.has(finding.dedupeKey));
      this.activeKeys.clear();
      for (const key of nextActive) this.activeKeys.add(key);

      for (const finding of fresh) this.emit(this.toEvent(finding, nowMs));
      await this.learnLogins(
        snapshot.loggedInUsers.map((login) => loginKey(login.user, login.from)),
      );
      return fresh;
    } finally {
      this.polling = false;
    }
  }

  /** Loads the persisted login baseline once; a first run learns the current logins silently. */
  private async ensureKnownLogins(
    current: readonly { user: string; from: string }[],
  ): Promise<ReadonlySet<string>> {
    if (this.knownLogins !== null) return this.knownLogins;
    let stored: Set<string> | null = null;
    try {
      stored = await this.baseline.load();
    } catch (error) {
      logger.warn(
        { error: error instanceof Error ? error.message : String(error) },
        'host login baseline could not be loaded; every current login will alert until it can be',
      );
      // A failed load is not a first run: start empty (every login alerts), never learn the current ones silently.
      this.knownLogins = new Set();
      return this.knownLogins;
    }
    const learned = new Set(stored ?? current.map((login) => loginKey(login.user, login.from)));
    this.knownLogins = learned;
    if (stored === null) await this.persist([...learned]);
    return learned;
  }

  private async learnLogins(keys: readonly string[]): Promise<void> {
    const known = this.knownLogins;
    if (known === null) return;
    const added = keys.filter((key) => !known.has(key));
    for (const key of added) known.add(key);
    while (known.size > this.config.maxKnownLoginSources) {
      const oldest = known.values().next();
      if (oldest.done) break;
      known.delete(oldest.value);
    }
    if (added.length > 0) await this.persist(added);
  }

  private async persist(keys: readonly string[]): Promise<void> {
    try {
      await this.baseline.add(keys);
    } catch (error) {
      logger.warn(
        { error: error instanceof Error ? error.message : String(error) },
        'host login baseline could not be saved; kept in memory',
      );
    }
  }

  private toEvent(finding: HostFinding, nowMs: number): WatchdogEvent {
    return {
      id: this.generateId(),
      domain: HOST_EVENT_DOMAIN,
      severity: finding.severity,
      source: HOST_EVENT_SOURCE,
      detectedAt: new Date(nowMs).toISOString(),
      summary: finding.summary,
      rawEvidence: { kind: finding.kind, level: finding.level, ...finding.evidence },
    };
  }
}
