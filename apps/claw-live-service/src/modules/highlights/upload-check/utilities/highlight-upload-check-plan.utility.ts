import { LiveRole } from '../../../../common/enums/live-role.enum';
import { highlightScanExtraMs } from '../../contracts/utilities/highlight-scan-window.utility';
import {
  HIGHLIGHT_UPLOAD_CHECK_BUDGET_MS,
  HIGHLIGHT_UPLOAD_CHECK_MAX_ATTEMPTS,
  HIGHLIGHT_UPLOAD_CHECK_RETRY_DELAYS_MS,
} from '../constants/highlight-upload-check.constants';

/**
 * What to do after a scan that gave no verdict. `attempts` counts this one (the first claim is 1). Null means
 * the window is over: the upload is refused with HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE, never accepted unscanned.
 */
export function highlightUploadRetryDelayMs(
  attempts: number,
  queuedAt: Date,
  now: Date = new Date(),
  sizeBytes: bigint = 0n,
): number | null {
  if (attempts >= HIGHLIGHT_UPLOAD_CHECK_MAX_ATTEMPTS) return null;
  const waited = now.getTime() - queuedAt.getTime();
  const delay =
    HIGHLIGHT_UPLOAD_CHECK_RETRY_DELAYS_MS[attempts - 1] ??
    HIGHLIGHT_UPLOAD_CHECK_RETRY_DELAYS_MS.at(-1) ??
    0;
  const budget = HIGHLIGHT_UPLOAD_CHECK_BUDGET_MS + highlightScanExtraMs(sizeBytes);
  return waited + delay > budget ? null : delay;
}

/**
 * The explicit development switch that lets an upload skip the scanner. It needs ALL of: the flag, a
 * non-production NODE_ENV, and the `all` role (the single-process development stack). The production worker
 * has no such variable in its configuration at all, and the API schema refuses the flag in production.
 */
export function highlightUploadScanMaySkip(config: {
  HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP?: boolean;
  NODE_ENV: string;
  LIVE_ROLE: LiveRole;
}): boolean {
  return (
    config.HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP === true &&
    config.NODE_ENV !== 'production' &&
    config.LIVE_ROLE === LiveRole.ALL
  );
}
