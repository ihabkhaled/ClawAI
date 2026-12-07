import { WATCHDOG_POSTGRES_ROW_LEVEL_FLAGGING_ENABLED } from '../../shared/feature-flags';
import { parsePostgresUrl, type PgConnectionTarget } from './pg-wire';
import type { AuthFailureThresholds, ConnectionSpikeThresholds } from './types';

export const DEFAULT_WATCH_INTERVAL_MS = 15_000;

/** A Prisma pool filling from 1 to 7 connections is normal: below this floor nothing is a spike. */
export const DEFAULT_SPIKE_MIN_CONNECTIONS = 40;

export const DEFAULT_CONNECTION_SPIKE_THRESHOLDS: ConnectionSpikeThresholds = {
  minBaselineSamples: 3,
  spikeMultiplier: 2.5,
  minAbsoluteJump: DEFAULT_SPIKE_MIN_CONNECTIONS,
  historySize: 20,
};

/** `WATCHDOG_POSTGRES_SPIKE_MIN_CONNECTIONS` overrides the floor; anything but a positive integer keeps 40. */
export function loadConnectionSpikeThresholds(
  env: Record<string, string | undefined> = process.env,
): ConnectionSpikeThresholds {
  const parsed = Number.parseInt(env['WATCHDOG_POSTGRES_SPIKE_MIN_CONNECTIONS'] ?? '', 10);
  return {
    ...DEFAULT_CONNECTION_SPIKE_THRESHOLDS,
    minAbsoluteJump: Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_SPIKE_MIN_CONNECTIONS,
  };
}

export const DEFAULT_AUTH_FAILURE_THRESHOLDS: AuthFailureThresholds = {
  windowMs: 5 * 60_000,
  maxFailures: 5,
};

/**
 * Admin-configurable: whether this watcher may flag that a query touched a
 * sensitive-looking table/column name. OFF by default — see
 * `src/shared/feature-flags.ts` for why. Read as a function (not the raw
 * constant) so callers/tests can override it without touching env vars.
 */
export function isRowLevelFlaggingEnabled(): boolean {
  return WATCHDOG_POSTGRES_ROW_LEVEL_FLAGGING_ENABLED;
}

export interface PostgresTargetsConfig {
  targets: PgConnectionTarget[];
  /** Entries that were set but are not a valid postgres URL (never includes the URL itself). */
  invalidCount: number;
  longQueryMs: number;
}

/**
 * Reads `WATCHDOG_POSTGRES_URL`: one or more comma-separated `postgres://` URLs of the
 * read-only monitoring role (`infra/postgres/watchdog-readonly-role.sql`), one per instance.
 * Unset or empty means "not configured" and the watcher stays idle with that reason.
 */
export function loadPostgresTargetsConfig(
  env: Record<string, string | undefined> = process.env,
): PostgresTargetsConfig {
  const raw = env['WATCHDOG_POSTGRES_URL'] ?? '';
  const targets: PgConnectionTarget[] = [];
  let invalidCount = 0;
  for (const entry of raw.split(',').map((part) => part.trim())) {
    if (entry === '') {
      continue;
    }
    try {
      targets.push(parsePostgresUrl(entry));
    } catch {
      invalidCount += 1;
    }
  }
  const parsedLongQuery = Number.parseInt(env['WATCHDOG_POSTGRES_LONG_QUERY_MS'] ?? '', 10);
  return {
    targets,
    invalidCount,
    longQueryMs:
      Number.isFinite(parsedLongQuery) && parsedLongQuery > 0 ? parsedLongQuery : 5 * 60_000,
  };
}
