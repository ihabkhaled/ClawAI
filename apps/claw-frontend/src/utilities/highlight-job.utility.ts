import { HighlightPauseReason } from '@claw/shared-types';
import type { HighlightConfigResponse, HighlightJobDetail } from '@claw/shared-types';

/** At the approved cap: twice the cap, within the maximum. Out of credit: the cap already approved. */
export function suggestHighlightResumeCap(
  job: HighlightJobDetail,
  config: HighlightConfigResponse,
): number {
  const wanted =
    job.pauseReason === HighlightPauseReason.APPROVED_CAP
      ? job.approvedMaxMicroUsd * 2
      : job.approvedMaxMicroUsd;
  return Math.min(wanted, config.maxApprovedMaxMicroUsd);
}
