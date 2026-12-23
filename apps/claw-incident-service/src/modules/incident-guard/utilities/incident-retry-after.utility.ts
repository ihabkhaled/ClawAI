import { randomInt } from 'node:crypto';

import { INCIDENT_RETRY_JITTER_DIVISOR } from '../constants/incident-guard.constants';

/**
 * Seconds a refused client is told to wait: at least 1, never above `maxSeconds`, with a random fifth so clients do not
 * all come back in the same second, also when the wait is cut to the maximum.
 */
export function jitteredRetryAfter(seconds: number, maxSeconds: number): number {
  const wait = Math.max(1, Math.min(seconds, maxSeconds));
  const spread = Math.ceil(wait / INCIDENT_RETRY_JITTER_DIVISOR);
  const start = Math.min(wait, maxSeconds - spread);
  return Math.max(1, start + randomInt(0, spread + 1));
}
