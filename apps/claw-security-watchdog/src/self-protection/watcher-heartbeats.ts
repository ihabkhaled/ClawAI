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

export interface WatcherHeartbeatRegistryOptions {
  /** A watcher silent longer than this, in ms, is reported as silenced. */
  maxSilenceMs: number;
  now?: () => Date;
}

export class WatcherHeartbeatRegistry {
  private readonly lastHeartbeatAt = new Map<string, Date>();
  private readonly maxSilenceMs: number;
  private readonly now: () => Date;

  constructor(options: WatcherHeartbeatRegistryOptions) {
    this.maxSilenceMs = options.maxSilenceMs;
    this.now = options.now ?? (() => new Date());
  }

  /** Call this from a watcher's main loop to prove it is still alive. */
  recordHeartbeat(watcherName: string, at: Date = this.now()): void {
    this.lastHeartbeatAt.set(watcherName, at);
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
    if (!last) return true;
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
}
