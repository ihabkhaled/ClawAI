// When and how long the link check waits before it asks again. Pure, so the timing is testable.

import { HighlightErrorCode } from '@claw/shared-types';

import { isYoutubeWatchUrl } from '../../../sources/utilities/server-pull-url.utility';
import {
  HIGHLIGHT_PROBE_RETRY_JITTER,
  HIGHLIGHT_PROBE_RETRY_MIN_ATTEMPT_MS,
  HIGHLIGHT_PROBE_RETRY_WAITS_MS,
} from '../constants/highlight-probe-resilience.constants';

/**
 * A failure worth waiting for: a timeout anywhere, or YouTube's server block (a bot check or withheld
 * formats; it comes and goes per address and moment). A 403 from another site, a missing video, a
 * limit or a rate answer is final.
 */
export function isHighlightProbeRetryable(watchUrl: string, code: HighlightErrorCode): boolean {
  return (
    code === HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT ||
    (code === HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED && isYoutubeWatchUrl(watchUrl))
  );
}

/**
 * The jittered wait before retry `retryIndex` (0 = the first retry); null past the last one.
 * `random` is in [0, 1).
 */
export function highlightProbeRetryWaitMs(retryIndex: number, random: () => number): number | null {
  const base = HIGHLIGHT_PROBE_RETRY_WAITS_MS.at(retryIndex);
  if (base === undefined) return null;
  const factor = 1 - HIGHLIGHT_PROBE_RETRY_JITTER + random() * 2 * HIGHLIGHT_PROBE_RETRY_JITTER;
  return Math.round(base * factor);
}

/** True when the wait plus a useful attempt still fits in what is left of the budget. */
export function highlightProbeRetryFits(remainingMs: number, waitMs: number): boolean {
  return remainingMs - waitMs >= HIGHLIGHT_PROBE_RETRY_MIN_ATTEMPT_MS;
}

/** Waits `ms`; resolves false at once (or early) when the signal aborts, true after the full wait. */
export function waitForHighlightProbeRetry(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted === true) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
