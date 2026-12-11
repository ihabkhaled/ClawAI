import { HighlightClipStatus, HighlightJobStatus, HighlightPauseReason } from '@claw/shared-types';
import type {
  HighlightClipView,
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

/** Clips that count as a result: one whose render failed left nothing to download. */
export function countMadeHighlightClips(clips: readonly HighlightClipView[]): number {
  return clips.filter((clip) => clip.status !== HighlightClipStatus.FAILED).length;
}

/** The sentence that says why a job is paused (`highlights.job.*`); an unnamed reason reads as credit. */
export function highlightPauseMessageKey(
  reason: HighlightPauseReason | null,
): 'highlights.job.pausedCap' | 'highlights.job.pausedTokens' | 'highlights.job.pausedCredits' {
  if (reason === HighlightPauseReason.APPROVED_CAP) {
    return 'highlights.job.pausedCap';
  }
  if (reason === HighlightPauseReason.TOKENS) {
    return 'highlights.job.pausedTokens';
  }
  return 'highlights.job.pausedCredits';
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
