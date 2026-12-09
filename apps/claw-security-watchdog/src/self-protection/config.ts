/**
 * Env-var configuration for the self-protection module, same pattern as
 * `watchers/log/config.ts` and `retention/config.ts`: every value is
 * overridable, with a safe default, and this is the *only* file in this
 * module allowed to read `process.env` directly.
 */
import type { SelfProtectionConfig } from './types';

function envInt(name: string, fallback: number): number {
  // `name` is always a literal env-var key passed by this function's call sites below, never
  // request/user input.
  // eslint-disable-next-line security/detect-object-injection
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function envList(name: string, fallback: readonly string[]): string[] {
  // `name` is always a literal env-var key passed by this function's call sites below, never
  // request/user input.
  // eslint-disable-next-line security/detect-object-injection
  const raw = process.env[name];
  if (!raw) return [...fallback];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/**
 * Watcher domain directories this service ships today (`src/watchers/*`).
 * Kept here only as the default "expected to heartbeat" list for
 * `GET /health/heartbeat` — override via
 * `WATCHDOG_SELF_PROTECTION_EXPECTED_WATCHERS` if a watcher is added or
 * removed without this file being updated in the same change.
 */
const DEFAULT_EXPECTED_WATCHERS: readonly string[] = [
  'log',
  'network',
  'container',
  'db-postgres',
  'db-redis-mongo',
  'mcp',
  'cert-vuln',
  'nginx',
  'fail2ban',
  'host',
];

export function loadSelfProtectionConfig(): SelfProtectionConfig {
  return {
    expectedWatchers: envList(
      'WATCHDOG_SELF_PROTECTION_EXPECTED_WATCHERS',
      DEFAULT_EXPECTED_WATCHERS,
    ),
    maxWatcherSilenceMs: envInt('WATCHDOG_SELF_PROTECTION_MAX_WATCHER_SILENCE_MS', 10 * 60_000),

    adminApiThrottleWindowMs: envInt('WATCHDOG_SELF_THROTTLE_ADMIN_WINDOW_MS', 60_000),
    adminApiThrottleMaxRequests: envInt('WATCHDOG_SELF_THROTTLE_ADMIN_MAX_REQUESTS', 120),

    heartbeatThrottleWindowMs: envInt('WATCHDOG_SELF_THROTTLE_HEARTBEAT_WINDOW_MS', 60_000),
    heartbeatThrottleMaxRequests: envInt('WATCHDOG_SELF_THROTTLE_HEARTBEAT_MAX_REQUESTS', 30),

    selfFailureThreshold: envInt('WATCHDOG_SELF_FAIL2BAN_THRESHOLD', 5),
    selfFailureWindowMs: envInt('WATCHDOG_SELF_FAIL2BAN_WINDOW_MS', 10 * 60_000),
    selfBanDurationMs: envInt('WATCHDOG_SELF_FAIL2BAN_BAN_DURATION_MS', 60 * 60_000),
  };
}
