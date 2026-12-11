/**
 * The watchdog's own health. Healthy only when the hash chain is intact and
 * being written AND every expected watcher is still heartbeating.
 *
 * Two surfaces read it: `GET /health/heartbeat` (every detail, never routed
 * by nginx) and `GET /health/public-check` (ok or not ok only, routed as
 * `/api/v1/watchdog-check`), which an outside uptime checker polls, so a
 * silenced or tampered watchdog is noticed from outside this host — see
 * `types.ts` for why that's the approved design instead of a second server.
 *
 * This module only needs a minimal duck-typed request/response, so it is
 * testable without a server.
 */

import { logger } from '../shared/logger';
import { runSilencingCheck, SilencingStateTracker } from './silencing-detection';
import type { SelfRequestThrottle } from './self-throttle';
import { verifyChainIntegrityFromStore, type HashChainStore } from './hash-chain';
import type { WatcherHeartbeatRegistry } from './watcher-heartbeats';
import type { ChainIntegrityResult, HeartbeatHealthResult, WatchdogEvent } from './types';

/** Either a whole chain to walk, or a verifier that walks it in slices. */
export type HeartbeatChainSource =
  | { chainStore: HashChainStore; verifyChain?: undefined }
  | { chainStore?: undefined; verifyChain: () => Promise<ChainIntegrityResult> };

export type HeartbeatHealthDeps = HeartbeatChainSource & {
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
  /** False when new events are not being added to the chain. */
  isChainBeingWritten?: () => boolean;
};

/** Computes the full health result. Pure async function — no HTTP concerns here. */
export async function getHeartbeatHealth(
  deps: HeartbeatHealthDeps,
): Promise<HeartbeatHealthResult> {
  const now = deps.now ?? (() => new Date());
  const chain =
    deps.verifyChain === undefined
      ? await verifyChainIntegrityFromStore(deps.chainStore)
      : await deps.verifyChain();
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

  const beingWritten = deps.isChainBeingWritten?.() ?? true;
  const healthy = chain.valid && beingWritten && silencedWatchers.length === 0;
  let reason: string | undefined;
  if (!chain.valid) {
    reason = `Hash chain integrity check failed: ${chain.reason ?? 'unknown reason'}`;
  } else if (silencedWatchers.length > 0) {
    reason = `Watcher(s) silenced: ${silencedWatchers.join(', ')}`;
  } else if (!beingWritten) {
    reason = 'New events are not being added to the hash chain.';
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
  return createHealthRequestHandler(() => getHeartbeatHealth(deduped), throttle);
}

/** The same endpoint over an already-built health reader (the cached one the service runs). */
export function createHealthRequestHandler(
  readHealth: () => Promise<HeartbeatHealthResult>,
  throttle?: SelfRequestThrottle,
): HeartbeatRequestHandler {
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

    const health = await readHealth();
    res.status(health.healthy ? 200 : 503).json(health);
  };
}

/**
 * The one answer nginx lets the internet see: `{"ok":true}` or `{"ok":false}`, never a watcher
 * name, a reason or a count. A failure to find out is "not ok".
 */
export function createPublicCheckHandler(
  readHealth: () => Promise<HeartbeatHealthResult>,
  throttle: SelfRequestThrottle,
): HeartbeatRequestHandler {
  return async (req, res) => {
    if (!throttle.recordRequest(req.ip ?? 'unknown').allowed) {
      res.status(429).json({ ok: false });
      return;
    }
    let ok = false;
    try {
      ok = (await readHealth()).healthy;
    } catch (error) {
      logger.warn({ error: String(error) }, 'public watchdog check could not read its health');
    }
    res.status(ok ? 200 : 503).json({ ok });
  };
}
