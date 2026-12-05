import type { ConnectionSpikeThresholds } from './types';

/**
 * Pure detector: is `current` a connection-count spike relative to `history`
 * (prior samples for the same database, oldest first, excluding `current`)?
 *
 * Requires a minimum baseline size so a cold start (no history yet) never
 * false-positives, and an absolute floor so tiny databases (e.g. 1 -> 2
 * connections) don't trigger on noise.
 */
export function detectConnectionSpike(
  history: readonly number[],
  current: number,
  thresholds: ConnectionSpikeThresholds,
): boolean {
  if (history.length < thresholds.minBaselineSamples) {
    return false;
  }
  if (current < thresholds.minAbsoluteJump) {
    return false;
  }
  const average = history.reduce((sum, value) => sum + value, 0) / history.length;
  if (average <= 0) {
    return current >= thresholds.minAbsoluteJump;
  }
  return current >= average * thresholds.spikeMultiplier;
}

/** Appends `value` to `history`, trimming to at most `maxSize` most-recent entries. */
export function pushBounded<T>(history: readonly T[], value: T, maxSize: number): T[] {
  const next = [...history, value];
  return next.length > maxSize ? next.slice(next.length - maxSize) : next;
}

/** Prunes timestamps older than `windowMs` relative to `now`, then appends `timestamp`. */
export function trackWindowedEvent(
  history: readonly Date[],
  timestamp: Date,
  now: Date,
  windowMs: number,
): Date[] {
  const withNew = [...history, timestamp];
  return withNew.filter((entry) => now.getTime() - entry.getTime() <= windowMs);
}

/** Pure detector: has `count` reached/exceeded `maxFailures` within the tracked window? */
export function detectRepeatedAuthFailures(count: number, maxFailures: number): boolean {
  return count >= maxFailures;
}

export {
  matchInjectionShapedQuery,
  matchSensitiveIdentifiers,
  severityForInjectionMatches,
} from './patterns';
