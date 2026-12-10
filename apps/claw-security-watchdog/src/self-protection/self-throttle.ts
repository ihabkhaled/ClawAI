/**
 * Self-rate-limiting for the watchdog's own endpoints (its admin API and
 * `GET /health/heartbeat` itself). If the watchdog is itself flooded with
 * requests — an attacker trying to exhaust it, or trying to bury the real
 * signal under noise before tampering with it — this throttles per-source
 * before any expensive work (chain verification, a DB query, ...) runs.
 *
 * Fixed-window counter, keyed by whatever the caller considers a "source"
 * (normally a source IP, `req.ip`-style). Deliberately simple: a sliding
 * window or token bucket buys smoother behavior at the margin but this is
 * a self-defense mechanism, not the product's real rate limiter (that's
 * `rules/58-auth-route-rate-limits.md` territory elsewhere in the repo) —
 * simple and easy to reason about under attack wins here.
 */

import { setBounded } from '../watchers/bounded-map';
import type { SelfProtectionConfig, ThrottleDecision } from './types';

/** Sources remembered at once. Past it the least recently seen one is forgotten. */
export const MAX_THROTTLE_KEYS = 10_000;

export interface SelfRequestThrottleOptions {
  /** Window length in ms. */
  windowMs: number;
  /** Max requests allowed from one key within one window. */
  maxRequestsPerWindow: number;
  maxKeys?: number;
  now?: () => number;
}

interface WindowState {
  windowStartedAt: number;
  count: number;
}

export class SelfRequestThrottle {
  private readonly windows = new Map<string, WindowState>();
  private readonly windowMs: number;
  private readonly maxRequestsPerWindow: number;
  private readonly maxKeys: number;
  private readonly now: () => number;

  constructor(options: SelfRequestThrottleOptions) {
    this.windowMs = options.windowMs;
    this.maxRequestsPerWindow = options.maxRequestsPerWindow;
    this.maxKeys = options.maxKeys ?? MAX_THROTTLE_KEYS;
    this.now = options.now ?? (() => Date.now());
  }

  /** Records one request from `key` and decides whether to let it through. */
  recordRequest(key: string): ThrottleDecision {
    const now = this.now();
    const existing = this.windows.get(key);

    const windowState =
      existing && now - existing.windowStartedAt < this.windowMs
        ? existing
        : { windowStartedAt: now, count: 0 };

    windowState.count += 1;
    setBounded(this.windows, key, windowState, this.maxKeys);

    if (windowState.count > this.maxRequestsPerWindow) {
      const retryAfterMs = Math.max(0, windowState.windowStartedAt + this.windowMs - now);
      return { allowed: false, retryAfterMs, remaining: 0 };
    }

    return { allowed: true, remaining: this.maxRequestsPerWindow - windowState.count };
  }

  /** `true` if `key` is currently over its limit, without recording a new request. */
  isFlooding(key: string): boolean {
    const now = this.now();
    const existing = this.windows.get(key);
    if (!existing || now - existing.windowStartedAt >= this.windowMs) return false;
    return existing.count > this.maxRequestsPerWindow;
  }

  /** How many sources are remembered right now. */
  trackedKeys(): number {
    return this.windows.size;
  }

  /** Drops all tracked windows. Test use only. */
  reset(): void {
    this.windows.clear();
  }
}

/**
 * Self-throttle for the admin API, sized from `config.ts` (the only file in
 * this module that reads `process.env`): generous enough for real admin
 * use, tight under flood.
 */
export function createAdminApiThrottle(config: SelfProtectionConfig): SelfRequestThrottle {
  return new SelfRequestThrottle({
    windowMs: config.adminApiThrottleWindowMs,
    maxRequestsPerWindow: config.adminApiThrottleMaxRequests,
  });
}

/** Self-throttle for `GET /health/heartbeat`: external uptime checkers poll every 1-5 min. */
export function createHeartbeatThrottle(config: SelfProtectionConfig): SelfRequestThrottle {
  return new SelfRequestThrottle({
    windowMs: config.heartbeatThrottleWindowMs,
    maxRequestsPerWindow: config.heartbeatThrottleMaxRequests,
  });
}
