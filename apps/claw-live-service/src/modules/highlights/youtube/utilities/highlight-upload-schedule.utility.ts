import { highlightQuotaDay } from '../../contracts/utilities/highlight-quota-day.utility';
import {
  HIGHLIGHT_QUOTA_RESET_MARGIN_MS,
  HIGHLIGHT_QUOTA_RESET_MAX_STEPS,
  HIGHLIGHT_QUOTA_RESET_STEP_MS,
  HIGHLIGHT_REQUEUE_MAX_MS,
  HIGHLIGHT_REQUEUE_MIN_MS,
} from '../constants/highlight-youtube-upload.constants';
import type { HighlightYoutubeTimings } from '../types/highlight-google.types';
import type {
  HighlightUploadCandidate,
  HighlightUserUploadUsage,
} from '../types/highlight-publication.types';

/**
 * Just after the next midnight Pacific, when YouTube's quota resets. It walks whole hours (Pacific
 * midnight is always one in UTC), so both daylight-saving changes come out right.
 */
export function highlightNextQuotaReset(now: Date): Date {
  const today = highlightQuotaDay(now);
  let at =
    Math.ceil((now.getTime() + 1) / HIGHLIGHT_QUOTA_RESET_STEP_MS) * HIGHLIGHT_QUOTA_RESET_STEP_MS;
  for (let step = 0; step < HIGHLIGHT_QUOTA_RESET_MAX_STEPS; step += 1) {
    if (highlightQuotaDay(new Date(at)) !== today) break;
    at += HIGHLIGHT_QUOTA_RESET_STEP_MS;
  }
  return new Date(at + HIGHLIGHT_QUOTA_RESET_MARGIN_MS);
}

/** A later try waits a quarter of the item's age: soon at first, rarely after a long failure. */
export function highlightRequeueAt(createdAt: Date, now: Date): Date {
  const quarter = Math.floor((now.getTime() - createdAt.getTime()) / 4);
  const wait = Math.min(HIGHLIGHT_REQUEUE_MAX_MS, Math.max(HIGHLIGHT_REQUEUE_MIN_MS, quarter));
  return new Date(now.getTime() + wait);
}

/** Exponential from `retryBaseMs`, never above `retryMaxMs`, never below what Google asked. */
export function highlightRetryDelayMs(
  failures: number,
  retryAfterMs: number | null,
  timings: HighlightYoutubeTimings,
): number {
  const backoff = timings.retryBaseMs * 2 ** Math.max(0, failures - 1);
  return Math.min(timings.retryMaxMs, Math.max(backoff, retryAfterMs ?? 0));
}

/**
 * The fair order: the user with the fewest uploads today first, then the one served longest ago,
 * then the oldest item, a scheduled one counting from its publish time so a batch goes out in the
 * order it will publish. No plan jumps the queue.
 */
export function orderHighlightUploads(
  candidates: readonly HighlightUploadCandidate[],
  usage: ReadonlyMap<string, HighlightUserUploadUsage>,
): HighlightUploadCandidate[] {
  const count = (userId: string): number => usage.get(userId)?.insertCount ?? 0;
  const served = (userId: string): number => usage.get(userId)?.lastServedAt.getTime() ?? 0;
  const due = (item: HighlightUploadCandidate): number =>
    (item.publishAt ?? item.createdAt).getTime();
  return [...candidates].sort(
    (left, right) =>
      count(left.userId) - count(right.userId) ||
      served(left.userId) - served(right.userId) ||
      due(left) - due(right),
  );
}
