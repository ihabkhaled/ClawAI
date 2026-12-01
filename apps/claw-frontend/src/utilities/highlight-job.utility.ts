import { HighlightJobStatus, HighlightPauseReason } from '@claw/shared-types';
import type {
  HighlightConfigResponse,
  HighlightJobDetail,
  HighlightJobSummary,
} from '@claw/shared-types';

/**
 * Whether an ended job made anything there is a download time for: it completed, or it has clips.
 */
export function hasHighlightResults(job: HighlightJobSummary, clipCount: number): boolean {
  return (
    job.status === HighlightJobStatus.COMPLETED ||
    job.status === HighlightJobStatus.COMPLETED_PARTIAL ||
    clipCount > 0
  );
}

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
