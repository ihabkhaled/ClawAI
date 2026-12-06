/**
 * `GET /health/heartbeat` — the one HTTP surface a free external uptime
 * checker (UptimeRobot, cron-job.org, ...) polls to know the watchdog is
 * alive, intact and not silenced. Returns 200 only when the hash chain is
 * intact AND every expected watcher is still heartbeating; any other case
 * is a non-200 with a `reason`, so the external checker's "down" alert is
 * the thing that actually notices a silenced/tampered watchdog — see
 * `types.ts` for why that's the approved design instead of a second server.
 *
 * Wiring this into the real HTTP server (Express/Nest/whatever the service
 * scaffold ends up using) is outside this folder's scope; this module only
 * needs a minimal duck-typed request/response so it compiles and is
 * testable without a framework dependency.
 */

import { runSilencingCheck, SilencingStateTracker } from './silencing-detection';
import type { SelfRequestThrottle } from './self-throttle';
import { verifyChainIntegrityFromStore, type HashChainStore } from './hash-chain';
import type { WatcherHeartbeatRegistry } from './watcher-heartbeats';
import type { HeartbeatHealthResult, WatchdogEvent } from './types';

export interface HeartbeatHealthDeps {
  chainStore: HashChainStore;
  heartbeatRegistry: WatcherHeartbeatRegistry;
  /** Watcher names this process is expected to be running (log, network, process, ...). */
  expectedWatchers: readonly string[];
  now?: () => Date;
  /**
   * Optional: when provided, a broken chain or a silenced watcher is also
   * raised as a `WatchdogEvent` (see `silencing-detection.ts`) instead of
   * only affecting this endpoint's own response.
   */
  emitSilencingEvents?: boolean;
  emit?: (event: WatchdogEvent) => void;
  /** Dedupes silencing events across calls. `createHeartbeatRequestHandler` makes one when absent. */
  silencingTracker?: SilencingStateTracker;
}

/** Computes the full health result. Pure async function — no HTTP concerns here. */
export async function getHeartbeatHealth(
  deps: HeartbeatHealthDeps,
): Promise<HeartbeatHealthResult> {
  const now = deps.now ?? (() => new Date());
  const chain = await verifyChainIntegrityFromStore(deps.chainStore);
  const watchers = deps.heartbeatRegistry.getStatus(deps.expectedWatchers);
  const silencedWatchers = watchers.filter((w) => w.silenced).map((w) => w.name);

  if (deps.emitSilencingEvents) {
    runSilencingCheck({
      chainIntegrity: chain,
      silencedWatchers,
      tracker: deps.silencingTracker,
      now,
      emit: deps.emit,
    });
  }

  const healthy = chain.valid && silencedWatchers.length === 0;
  let reason: string | undefined;
  if (!chain.valid) {
    reason = `Hash chain integrity check failed: ${chain.reason ?? 'unknown reason'}`;
  } else if (silencedWatchers.length > 0) {
    reason = `Watcher(s) silenced: ${silencedWatchers.join(', ')}`;
  }

  return { healthy, checkedAt: now(), chain, watchers, reason };
}

/** Minimal request shape this module needs — satisfied by Express, Fastify, Nest, or a plain object. */
export interface MinimalHeartbeatRequest {
  /** Caller IP, used only for self-throttling. */
  ip?: string;
}

/** Minimal response shape this module needs to write an HTTP response. */
export interface MinimalHeartbeatResponse {
  status(code: number): MinimalHeartbeatResponse;
  json(body: unknown): void;
}

export type HeartbeatRequestHandler = (
  req: MinimalHeartbeatRequest,
  res: MinimalHeartbeatResponse,
) => Promise<void>;

/**
 * Builds the actual request handler to mount at `GET /health/heartbeat`.
 * Self-throttles first (an external uptime checker never needs more than a
 * handful of requests a minute; anything far beyond that is itself a signal
 * worth not spending chain-verification work on), then computes health.
 */
export function createHeartbeatRequestHandler(
  deps: HeartbeatHealthDeps,
  throttle?: SelfRequestThrottle,
): HeartbeatRequestHandler {
  const deduped: HeartbeatHealthDeps = {
    ...deps,
    silencingTracker: deps.silencingTracker ?? new SilencingStateTracker(),
  };
  return async (req, res) => {
    const throttleKey = req.ip ?? 'unknown';
    if (throttle) {
      const decision = throttle.recordRequest(throttleKey);
      if (!decision.allowed) {
        res.status(429).json({
          healthy: false,
          reason: 'Rate-limited: too many requests to /health/heartbeat.',
          retryAfterMs: decision.retryAfterMs,
        });
        return;
      }
    }

    const health = await getHeartbeatHealth(deduped);
    res.status(health.healthy ? 200 : 503).json(health);
  };
}
