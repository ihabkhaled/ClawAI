/**
 * Tracks the last time each watcher (log, network, process, ...) proved it
 * is actually running, so `GET /health/heartbeat` can tell "the process is
 * up" apart from "the process is up but every watcher inside it silently
 * died" — the exact failure mode a tampered/killed watcher would produce
 * without crashing the whole service.
 *
 * Each watcher calls `recordHeartbeat(name)` on every pass through its main
 * loop (reading a batch of log lines, scanning ports, ...). This module
 * does not start any timers itself — it is a pure, synchronous registry so
 * it stays trivially unit-testable; something at service startup (outside
 * this folder's scope) is expected to poll `getSilencedWatchers` on a timer
 * if it wants to do more than answer `/health/heartbeat` on demand.
 */

import { domainsForWatcher } from './watcher-domains.constants';

export interface WatcherHeartbeatRegistryOptions {
  /** A watcher silent longer than this, in ms, is reported as silenced. */
  maxSilenceMs: number;
  /**
   * How long after this registry is created a watcher that has not reported yet is still given
   * the benefit of the doubt (its first pass has not run). Defaults to 0, which keeps "never
   * reported" meaning silenced at once.
   */
  startupGraceMs?: number;
  now?: () => Date;
}

/** What a watcher says about its own input. `idle` is idle-by-design, never a tamper signal. */
export interface WatcherStatusDeclaration {
  state: 'active' | 'idle';
  /** Short machine reason, e.g. `docker-unreachable`; `null` when active. */
  reason: string | null;
  /** One human sentence for the dashboard. */
  message: string;
}

export type WatcherState = 'active' | 'idle' | 'silenced';

/** One dashboard row: liveness merged with the watcher's declared status. */
export interface WatcherSnapshot {
  name: string;
  domain: string;
  state: WatcherState;
  reason: string | null;
  message: string;
  lastHeartbeatAt: Date | null;
  /** Smoothed seconds between this watcher's heartbeats; null until it has beaten twice. */
  intervalSeconds: number | null;
}

/** Weight of the newest gap in the smoothed heartbeat interval. */
const INTERVAL_SMOOTHING = 0.3;

export class WatcherHeartbeatRegistry {
  private readonly lastHeartbeatAt = new Map<string, Date>();
  private readonly maxSilenceMs: number;
  private readonly intervalMs = new Map<string, number>();
  private readonly declared = new Map<string, WatcherStatusDeclaration>();
  private readonly startupGraceMs: number;
  private readonly createdAt: Date;
  private readonly now: () => Date;

  constructor(options: WatcherHeartbeatRegistryOptions) {
    this.maxSilenceMs = options.maxSilenceMs;
    this.startupGraceMs = options.startupGraceMs ?? 0;
    this.now = options.now ?? (() => new Date());
    this.createdAt = this.now();
  }

  /** Records what the watcher says about its input (active, or idle with a reason). */
  setStatus(watcherName: string, status: WatcherStatusDeclaration): void {
    this.declared.set(watcherName, status);
  }

  /** `true` while a never-reported watcher is still inside the startup grace window. */
  private inStartupGrace(): boolean {
    return this.now().getTime() - this.createdAt.getTime() < this.startupGraceMs;
  }

  /** Call this from a watcher's main loop to prove it is still alive. */
  recordHeartbeat(watcherName: string, at: Date = this.now()): void {
    const previous = this.lastHeartbeatAt.get(watcherName);
    if (previous !== undefined && at.getTime() > previous.getTime()) {
      const gap = at.getTime() - previous.getTime();
      const smoothed = this.intervalMs.get(watcherName);
      this.intervalMs.set(
        watcherName,
        smoothed === undefined ? gap : smoothed + INTERVAL_SMOOTHING * (gap - smoothed),
      );
    }
    this.lastHeartbeatAt.set(watcherName, at);
  }

  /** Smoothed seconds between this watcher's heartbeats, or null before two heartbeats. */
  getIntervalSeconds(watcherName: string): number | null {
    const ms = this.intervalMs.get(watcherName);
    return ms === undefined ? null : Math.round(ms / 100) / 10;
  }

  getLastHeartbeat(watcherName: string): Date | null {
    return this.lastHeartbeatAt.get(watcherName) ?? null;
  }

  /**
   * `true` when `watcherName` has never heartbeated, or last did so longer
   * than `maxSilenceMs` ago.
   */
  isSilenced(watcherName: string): boolean {
    const last = this.lastHeartbeatAt.get(watcherName);
    if (!last) return !this.inStartupGrace();
    return this.now().getTime() - last.getTime() > this.maxSilenceMs;
  }

  /** Reports every watcher in `expectedWatchers` that is currently silenced. */
  getSilencedWatchers(expectedWatchers: readonly string[]): string[] {
    return expectedWatchers.filter((name) => this.isSilenced(name));
  }

  /** Status of every watcher in `expectedWatchers`, for the heartbeat endpoint's response body. */
  getStatus(
    expectedWatchers: readonly string[],
  ): Array<{ name: string; lastHeartbeatAt: Date | null; silenced: boolean }> {
    return expectedWatchers.map((name) => ({
      name,
      lastHeartbeatAt: this.getLastHeartbeat(name),
      silenced: this.isSilenced(name),
    }));
  }

  /**
   * One row per (watcher, dashboard domain). Silenced means the watcher reported and then went
   * quiet (or never reported once the startup grace passed); idle means it is alive and told us
   * why it has no input; active means it is alive and receiving input.
   */
  snapshot(expectedWatchers: readonly string[]): WatcherSnapshot[] {
    return expectedWatchers.flatMap((name) => {
      const last = this.getLastHeartbeat(name);
      const declared = this.declared.get(name);
      const base = this.describe(name, last, declared);
      return domainsForWatcher(name).map((domain) => ({
        name,
        domain,
        ...base,
        lastHeartbeatAt: last,
        intervalSeconds: this.getIntervalSeconds(name),
      }));
    });
  }

  private describe(
    name: string,
    last: Date | null,
    declared: WatcherStatusDeclaration | undefined,
  ): { state: WatcherState; reason: string | null; message: string } {
    if (!last) {
      return this.inStartupGrace()
        ? { state: 'idle', reason: 'starting', message: `The ${name} watcher is starting.` }
        : {
            state: 'silenced',
            reason: 'never-reported',
            message: `The ${name} watcher has not reported since the service started.`,
          };
    }
    if (this.isSilenced(name)) {
      return {
        state: 'silenced',
        reason: 'heartbeat-stale',
        message: `The ${name} watcher stopped reporting.`,
      };
    }
    if (declared?.state === 'idle') {
      return { state: 'idle', reason: declared.reason, message: declared.message };
    }
    return {
      state: 'active',
      reason: null,
      message: declared?.message ?? `The ${name} watcher is receiving input.`,
    };
  }
}
