/**
 * Why a call to the paid fetch service gave nothing usable (ADR-302). Never carries the token, the
 * vendor's raw answer or the download link.
 * - REJECTED: the service refused the key (401/403).
 * - UNREACHABLE: no answer in time, a network failure or a 5xx/429.
 * - NO_RESULT: an answer that holds no usable item (the actor said `ok: false`, an empty list, a
 *   malformed item, a link off the vendor's host).
 * - PLAN_LIMIT: the actor refuses this account's plan ("Monthly run limit exceeded per user").
 */
export type HighlightSourceFetchFailure = 'REJECTED' | 'UNREACHABLE' | 'NO_RESULT' | 'PLAN_LIMIT';

export class HighlightSourceFetchError extends Error {
  constructor(readonly failure: HighlightSourceFetchFailure) {
    super(`source fetch failed: ${failure}`);
    this.name = 'HighlightSourceFetchError';
  }
}
