import type { RetentionConfig } from './types';

/** Owner decision (2026-12-05 brief): logs kept 90 days + one offsite immutable copy. */
export const DEFAULT_RETENTION_DAYS = 90;

function envInt(name: string, fallback: number): number {
  // `name` is always a literal env-var key passed by this function's call sites below, never
  // request/user input.
  // eslint-disable-next-line security/detect-object-injection
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function envStr(name: string, fallback: string): string {
  // `name` is always a literal env-var key passed by this function's call sites below, never
  // request/user input.
  // eslint-disable-next-line security/detect-object-injection
  const raw = process.env[name]?.trim();
  // Explicit check instead of `raw || fallback`: an empty string after `.trim()` must still fall
  // back (unchanged behavior), which `??` alone would not do.
  return raw === undefined || raw === '' ? fallback : raw;
}

/**
 * Loads the retention job's configuration from env vars, same pattern as
 * `watchers/log/config.ts`: every value is overridable, with a safe default
 * so dev/test and a container behave the same way.
 */
export function loadRetentionConfig(): RetentionConfig {
  return {
    retentionDays: envInt('WATCHDOG_RETENTION_DAYS', DEFAULT_RETENTION_DAYS),
    batchSize: envInt('WATCHDOG_RETENTION_BATCH_SIZE', 500),
    intervalMs: envInt('WATCHDOG_RETENTION_INTERVAL_MS', 24 * 60 * 60_000),
    // Local path by default. Production MUST point this at real offsite
    // storage (a mounted bucket, rsync/second-host target, ...) or supply a
    // real OffsiteArchiver implementation — see
    // docs/08-runtime-devops/security-watchdog-infra.md.
    offsiteArchivePath: envStr(
      'WATCHDOG_OFFSITE_ARCHIVE_PATH',
      '/var/lib/claw-security-watchdog/offsite-archive',
    ),
  };
}
