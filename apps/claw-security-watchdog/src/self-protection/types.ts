/**
 * Shared types for the watchdog's self-protection module.
 *
 * This module exists because the watchdog is itself a target: anyone who
 * can silence or tamper with it defeats everything else this service does.
 * The approved design (see the 2026-12-05 owner Q&A) is: no second server,
 * no file-integrity cross-check against another host. Instead:
 *
 *  - a tamper-evident hash chain of every `WatchdogEvent` and every
 *    `watchdog_actions` entry, verified by this service's own
 *    `GET /health/heartbeat` endpoint (`hash-chain.ts`);
 *  - a free *external* uptime checker (UptimeRobot/cron-job.org-style)
 *    polling that endpoint, so a watchdog that goes dark or reports itself
 *    unhealthy gets alerted on from outside this host (see the service
 *    README for exact setup steps — that account is the operator's own
 *    action, not something code can do);
 *  - self-throttling and self-fail2ban on the watchdog's own endpoints, so
 *    the watchdog cannot be DoSed or brute-forced into silence either
 *    (`self-throttle.ts`, `self-fail2ban.ts`).
 */

import type { WatchdogEvent } from '../shared/event-bus';
import type { AutoActionAuditRecord } from '../auto-action/watchdog-actions-repository';

/** Re-exported so callers only need to import from this module. */
export type { WatchdogEvent };

/**
 * One row of the `watchdog_actions` audit log (`auto-action/watchdog-actions-repository.ts`).
 * Re-exported so chaining code can depend on this module alone; the schema itself is
 * auto-action's — this module never defines its own parallel shape for it.
 */
export type { AutoActionAuditRecord };

/** The two kinds of record this service chains for tamper-evidence. */
export type HashChainEntryKind = 'watchdog-event' | 'watchdog-action';

/** One link in the tamper-evident chain, as stored in `watchdog_log_chain`. */
export interface HashChainEntry {
  /** 0-based position in the chain. Must be contiguous with no gaps. */
  seq: number;
  kind: HashChainEntryKind;
  recordedAt: Date;
  /** The `WatchdogEvent` or `WatchdogActionLogEntry` this link records. */
  payload: Record<string, unknown>;
  /** Hex SHA-256 of the previous entry's `hash`, or {@link GENESIS_PREV_HASH} for `seq === 0`. */
  prevHash: string;
  /** Hex SHA-256 over `{ seq, kind, recordedAt, payload, prevHash }`. */
  hash: string;
}

/** `prevHash` value for the first entry in a chain — there is no real predecessor to hash. */
export const GENESIS_PREV_HASH = '0'.repeat(64);

/** Result of walking a chain end-to-end and recomputing every hash. */
export interface ChainIntegrityResult {
  valid: boolean;
  /** First `seq` whose stored hash/prevHash/sequencing didn't match what was recomputed. */
  brokenAtIndex?: number;
  /** Human-readable reason, present whenever `valid` is `false`. */
  reason?: string;
  /** Total entries examined. */
  entryCount: number;
}

/**
 * The boundary between this module's ban decisions and whatever actually
 * enforces a ban (fail2ban-client, an iptables wrapper, ...). The network
 * watcher's own fail2ban integration (`watchers/network/fail2ban-client.ts`)
 * shells out to real `fail2ban-client` commands via its own `CommandRunner`
 * abstraction; a thin adapter around that — or around `fail2ban-client set
 * <jail> banip <ip>` directly — can implement this same interface so both
 * "ban this IP because the network watcher said so" and "ban this IP
 * because it's hammering the watchdog's own admin API" go through one real
 * enforcement mechanism. Defined here, not imported from the network
 * watcher, so this module never has to block on that adapter landing first
 * (`InMemoryFailBanClient` in `self-fail2ban.ts` is the safe default until
 * it does).
 */
export interface FailBanClient {
  isBanned(ip: string): Promise<boolean>;
  ban(ip: string, durationMs: number, reason: string): Promise<void>;
  unban(ip: string): Promise<void>;
}

/** Env-var-driven configuration for this module, loaded once via `config.ts`. */
export interface SelfProtectionConfig {
  /** Watcher domain directories this process is expected to keep heartbeating. */
  expectedWatchers: readonly string[];
  /** A watcher silent longer than this is reported as silenced/possibly tampered with. */
  maxWatcherSilenceMs: number;

  /** Self-throttle window/limit for the watchdog's own admin API. */
  adminApiThrottleWindowMs: number;
  adminApiThrottleMaxRequests: number;

  /** Self-throttle window/limit for `GET /health/heartbeat` itself. */
  heartbeatThrottleWindowMs: number;
  heartbeatThrottleMaxRequests: number;

  /** Self-fail2ban: consecutive failed admin-API auth attempts, within the window, that bans an IP. */
  selfFailureThreshold: number;
  selfFailureWindowMs: number;
  selfBanDurationMs: number;
}

/** Outcome of asking the self-throttle whether to let one more request through. */
export interface ThrottleDecision {
  allowed: boolean;
  /** Present only when `allowed` is `false`: how long to wait before retrying. */
  retryAfterMs?: number;
  /** Requests remaining in the current window after this decision. */
  remaining: number;
}

/** Health of one watcher's periodic heartbeat, as reported by `GET /health/heartbeat`. */
export interface WatcherHeartbeatStatus {
  name: string;
  lastHeartbeatAt: Date | null;
  /** `true` when this watcher has gone silent for longer than the configured threshold. */
  silenced: boolean;
}

/** Full result of the heartbeat endpoint's health computation. */
export interface HeartbeatHealthResult {
  healthy: boolean;
  checkedAt: Date;
  chain: ChainIntegrityResult;
  watchers: WatcherHeartbeatStatus[];
  /** Present only when `healthy` is `false`: the first reason that made it so. */
  reason?: string;
}
