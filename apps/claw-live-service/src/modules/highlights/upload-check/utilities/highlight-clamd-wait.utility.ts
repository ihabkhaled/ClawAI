import {
  HIGHLIGHT_CLAMD_VERDICT_BASE_WAIT_MS,
  HIGHLIGHT_CLAMD_VERDICT_MIN_BYTES_PER_SECOND,
} from '../constants/highlight-upload-check.constants';

/**
 * How long the verdict of a stream of this size is waited for, from the last byte sent. clamd says nothing while
 * it scans, so no idle timeout can apply there: a base (a queued scan, a reload) plus the size at the slowest
 * rate we accept. Always bounded, and below clamd's own MaxScanTime, so clamd never ends the scan first.
 */
export function highlightClamdVerdictWaitMs(bytes: bigint): number {
  const scanMs = (Number(bytes) * 1000) / HIGHLIGHT_CLAMD_VERDICT_MIN_BYTES_PER_SECOND;
  return HIGHLIGHT_CLAMD_VERDICT_BASE_WAIT_MS + Math.ceil(scanMs);
}
