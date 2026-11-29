import { HIGHLIGHT_UNIT_BACKOFF_SECONDS } from '../../contracts/constants/highlight-engine.constants';
import { HIGHLIGHT_BACKOFF_JITTER_RATIO } from '../constants/highlight-engine-runtime.constants';

/**
 * The wait after attempt number `attempt` (1 based) failed: 10, 60, then 300 s, plus up to 20%
 * jitter so retries of parallel units do not arrive together. `random` is 0..1.
 */
export function highlightBackoffMs(attempt: number, random: number = Math.random()): number {
  const index = Math.min(Math.max(attempt, 1), HIGHLIGHT_UNIT_BACKOFF_SECONDS.length) - 1;
  const base = (HIGHLIGHT_UNIT_BACKOFF_SECONDS.at(index) ?? 0) * 1000;
  return Math.round(base * (1 + HIGHLIGHT_BACKOFF_JITTER_RATIO * random));
}
