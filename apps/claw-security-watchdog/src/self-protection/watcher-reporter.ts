/**
 * The process-wide watcher registry and the three calls a watcher makes on every pass. A single
 * shared instance is what lets `GET /health/heartbeat` and the dashboard see what the watchers
 * report. Watchers call `reportWatcherActive` / `reportWatcherIdle` on each pass or poll, even
 * when they found nothing, so a quiet healthy watcher is never mistaken for a dead one.
 */
import { loadSelfProtectionConfig } from './config';
import { WatcherHeartbeatRegistry, type WatcherSnapshot } from './watcher-heartbeats';

/** Why a watcher is alive but has nothing to read. A short machine value. */
export type WatcherIdleReason =
  | 'docker-unreachable'
  | 'feed-not-wired'
  | 'source-not-configured'
  | 'host-collector-missing'
  | 'host-collector-stale'
  | 'feed-unreachable'
  | `input-missing:${string}`
  | `input-unreadable:${string}`;

const shared: { registry: WatcherHeartbeatRegistry | null } = { registry: null };

/** The one registry for this process. Create it on first use from the self-protection config. */
export function getWatcherHeartbeatRegistry(): WatcherHeartbeatRegistry {
  shared.registry ??= (() => {
    const config = loadSelfProtectionConfig();
    return new WatcherHeartbeatRegistry({
      maxSilenceMs: config.maxWatcherSilenceMs,
      startupGraceMs: config.maxWatcherSilenceMs,
    });
  })();
  return shared.registry;
}

/** Test hook: drop the shared registry so the next call builds a fresh one. */
export function resetWatcherHeartbeatRegistry(): void {
  shared.registry = null;
}

/** The watcher is alive and receiving input. */
export function reportWatcherActive(watcherName: string, message?: string): void {
  const registry = getWatcherHeartbeatRegistry();
  registry.setStatus(watcherName, {
    state: 'active',
    reason: null,
    message: message ?? `The ${watcherName} watcher is receiving input.`,
  });
  registry.recordHeartbeat(watcherName);
}

/** The watcher is alive but has no input, by design or by missing setup. Not a tamper signal. */
export function reportWatcherIdle(
  watcherName: string,
  reason: WatcherIdleReason,
  message: string,
): void {
  const registry = getWatcherHeartbeatRegistry();
  registry.setStatus(watcherName, { state: 'idle', reason, message });
  registry.recordHeartbeat(watcherName);
}

/** Liveness only; keeps the status the watcher last declared. */
export function reportWatcherHeartbeat(watcherName: string): void {
  getWatcherHeartbeatRegistry().recordHeartbeat(watcherName);
}

/** What the HTTP layer serves: one row per watcher and dashboard domain. */
export function getWatcherSnapshot(): WatcherSnapshot[] {
  return getWatcherHeartbeatRegistry().snapshot(loadSelfProtectionConfig().expectedWatchers);
}
