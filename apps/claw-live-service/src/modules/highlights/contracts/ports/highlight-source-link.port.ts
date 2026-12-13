import type { HighlightSourceFetchLink } from '../../source-fetch/types/highlight-source-fetch.types';
import type { HighlightJobLease } from '../types/highlight-job.types';

/**
 * What PREFLIGHT and ACQUIRE may ask of the paid fetch service for a YouTube link our own server was
 * refused on (ADR-302). The worker holds no key, so it asks through the worker gateway; the API role holds
 * the sealed key, checks the job and its lease, counts the attempts and calls the vendor.
 * Provided under HIGHLIGHT_SOURCE_LINK_PORT. A call that cannot be answered is `false` / `null`, never a
 * throw, so the caller falls back to its own original error; only a lost lease propagates.
 */
export interface HighlightSourceLinkPort {
  /** True when the feature has a key, is switched on and the policy allows YouTube downloads. */
  isReady(lease: HighlightJobLease, signal: AbortSignal): Promise<boolean>;
  /**
   * A temporary download link no taller than `maxHeight`, or null when there is nothing usable (feature off,
   * attempts used up, the vendor failed). The URL is a short-lived signed address: never log it.
   */
  link(
    lease: HighlightJobLease,
    maxHeight: number,
    signal: AbortSignal,
  ): Promise<HighlightSourceFetchLink | null>;
}
