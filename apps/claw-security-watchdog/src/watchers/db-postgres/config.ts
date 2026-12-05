import { WATCHDOG_POSTGRES_ROW_LEVEL_FLAGGING_ENABLED } from '../../shared/feature-flags';
import type { AuthFailureThresholds, ConnectionSpikeThresholds } from './types';

export const DEFAULT_WATCH_INTERVAL_MS = 15_000;

export const DEFAULT_CONNECTION_SPIKE_THRESHOLDS: ConnectionSpikeThresholds = {
  minBaselineSamples: 3,
  spikeMultiplier: 2.5,
  minAbsoluteJump: 5,
  historySize: 20,
};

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
