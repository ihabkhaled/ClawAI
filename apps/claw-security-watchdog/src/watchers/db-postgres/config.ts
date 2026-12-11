import { WATCHDOG_POSTGRES_ROW_LEVEL_FLAGGING_ENABLED } from '../../shared/feature-flags';
import { logger } from '../../shared/logger';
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
 * `src/shared/feature-flags.ts` for why. This is the server default only; the
 * running watcher asks `createRowLevelFlaggingReader`, where the switch an
 * admin saved on the dashboard wins.
 */
export function isRowLevelFlaggingEnabled(): boolean {
  return WATCHDOG_POSTGRES_ROW_LEVEL_FLAGGING_ENABLED;
}

/** How long one answer is reused: a saved change takes effect within this. */
export const ROW_LEVEL_FLAGGING_REFRESH_MS = 30_000;

export interface RowLevelFlaggingReaderOptions {
  serverDefault?: () => boolean;
  refreshMs?: number;
  now?: () => number;
}

/**
 * The switch as it is now: what an admin saved (`readSaved`, null when never saved), else the
 * server default. If it cannot be read, the last answer stands; before any answer, the default.
 * Never throws.
 */
export function createRowLevelFlaggingReader(
  readSaved: () => Promise<boolean | null>,
  options: RowLevelFlaggingReaderOptions = {},
): () => Promise<boolean> {
  const serverDefault = options.serverDefault ?? isRowLevelFlaggingEnabled;
  const refreshMs = options.refreshMs ?? ROW_LEVEL_FLAGGING_REFRESH_MS;
  const now = options.now ?? Date.now;
  let last: boolean | null = null;
  let readAt = Number.NEGATIVE_INFINITY;
  return async () => {
    if (now() - readAt >= refreshMs) {
      readAt = now();
      try {
        last = (await readSaved()) ?? serverDefault();
      } catch (error) {
        logger.warn({ error: String(error) }, 'row-level flagging setting could not be read');
      }
    }
    return last ?? serverDefault();
  };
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
