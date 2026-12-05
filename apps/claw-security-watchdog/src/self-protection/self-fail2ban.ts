/**
 * Self-fail2ban for the watchdog's own admin API: repeated failed-auth
 * attempts against it, from one source IP, get that IP banned through the
 * same `FailBanClient` contract the network watcher's fail2ban integration
 * is expected to implement (see `types.ts` for why that interface lives
 * here rather than being imported from the network watcher).
 *
 * This module only decides *when* to ban; it never shells out or touches
 * fail2ban itself. `InMemoryFailBanClient` is both the test double and a
 * safe standalone default until a real `FailBanClient` is wired in.
 */

import type { FailBanClient, SelfProtectionConfig } from './types';

export interface SelfAdminAuthGuardOptions {
  /** Consecutive failed attempts from one IP, within `failureWindowMs`, that triggers a ban. */
  failureThreshold: number;
  /** Rolling window failures are counted within; a gap longer than this resets the count. */
  failureWindowMs: number;
  /** How long a ban lasts. */
  banDurationMs: number;
  now?: () => number;
}

interface FailureWindowState {
  windowStartedAt: number;
  count: number;
}

/**
 * Decision logic for the watchdog's own admin-API auth. Call
 * `recordFailedAuth` on every failed admin-API auth check and
 * `recordSuccessfulAuth` on every success; this bans through `failBanClient`
 * once an IP crosses the threshold, and never bothers it again until the
 * next qualifying burst.
 */
export class SelfAdminAuthGuard {
  private readonly windows = new Map<string, FailureWindowState>();
  private readonly failureThreshold: number;
  private readonly failureWindowMs: number;
  private readonly banDurationMs: number;
  private readonly now: () => number;

  constructor(
    private readonly failBanClient: FailBanClient,
    options: SelfAdminAuthGuardOptions,
  ) {
    this.failureThreshold = options.failureThreshold;
    this.failureWindowMs = options.failureWindowMs;
    this.banDurationMs = options.banDurationMs;
    this.now = options.now ?? (() => Date.now());
  }

  /**
   * Records one failed admin-API auth attempt from `ip`. Returns `true` if
   * this call just triggered a ban (useful for emitting a `WatchdogEvent`
   * from the caller without this module depending on the event bus).
   */
  async recordFailedAuth(ip: string): Promise<boolean> {
    const now = this.now();
    const existing = this.windows.get(ip);
    const windowState =
      existing && now - existing.windowStartedAt < this.failureWindowMs
        ? existing
        : { windowStartedAt: now, count: 0 };

    windowState.count += 1;
    this.windows.set(ip, windowState);

    if (windowState.count >= this.failureThreshold) {
      this.windows.delete(ip);
      await this.failBanClient.ban(
        ip,
        this.banDurationMs,
        `${windowState.count} failed admin-API auth attempts within ${this.failureWindowMs}ms.`,
      );
      return true;
    }
    return false;
  }

  /** Clears the failure count for `ip` after it successfully authenticates. */
  recordSuccessfulAuth(ip: string): void {
    this.windows.delete(ip);
  }

  async isBanned(ip: string): Promise<boolean> {
    return this.failBanClient.isBanned(ip);
  }
}

/** Builds a `SelfAdminAuthGuard` sized from `config.ts` (the only file in this module reading `process.env`). */
export function createSelfAdminAuthGuard(
  config: SelfProtectionConfig,
  failBanClient: FailBanClient,
): SelfAdminAuthGuard {
  return new SelfAdminAuthGuard(failBanClient, {
    failureThreshold: config.selfFailureThreshold,
    failureWindowMs: config.selfFailureWindowMs,
    banDurationMs: config.selfBanDurationMs,
  });
}

/**
 * In-memory `FailBanClient`. Safe standalone default: enforces bans for
 * this process's own lifetime via a plain Map, with no real firewall
 * effect. Replace with an adapter around the network watcher's real
 * fail2ban integration (or `fail2ban-client` directly) to make a ban here
 * actually block traffic.
 */
export class InMemoryFailBanClient implements FailBanClient {
  private readonly bannedUntil = new Map<string, number>();
  private readonly reasons = new Map<string, string>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  async isBanned(ip: string): Promise<boolean> {
    const until = this.bannedUntil.get(ip);
    if (until === undefined) return false;
    if (this.now() >= until) {
      this.bannedUntil.delete(ip);
      this.reasons.delete(ip);
      return false;
    }
    return true;
  }

  async ban(ip: string, durationMs: number, reason: string): Promise<void> {
    this.bannedUntil.set(ip, this.now() + durationMs);
    this.reasons.set(ip, reason);
  }

  async unban(ip: string): Promise<void> {
    this.bannedUntil.delete(ip);
    this.reasons.delete(ip);
  }

  /** Test/debug use: the reason the current ban (if any) was recorded for. */
  getBanReason(ip: string): string | undefined {
    return this.reasons.get(ip);
  }
}
