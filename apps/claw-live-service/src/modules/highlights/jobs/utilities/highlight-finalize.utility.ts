import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightClipStatus, HighlightRenditionStatus } from '../../../../generated/prisma';
import type {
  HighlightFinalizeClip,
  HighlightFinalizePlan,
  HighlightFinalizeStatusChange,
} from '../types/highlight-finalize.types';

/** A clip is downloadable when one of its renditions is ready. A removed clip stays removed. */
function settledStatus(clip: HighlightFinalizeClip): HighlightClipStatus {
  if (clip.status === HighlightClipStatus.DELETED || clip.status === HighlightClipStatus.EXPIRED) {
    return clip.status;
  }
  const downloadable = clip.renditions.some(
    (rendition) => rendition.status === HighlightRenditionStatus.READY,
  );
  return downloadable ? HighlightClipStatus.READY : HighlightClipStatus.FAILED;
}

/** Ready clips first, then the others, then removed ones; inside a group selection's order stays. */
function group(status: HighlightClipStatus): number {
  if (status === HighlightClipStatus.READY) return 0;
  return status === HighlightClipStatus.DELETED ? 2 : 1;
}

function statusChange(
  clip: HighlightFinalizeClip,
  status: HighlightClipStatus,
): HighlightFinalizeStatusChange[] {
  if (status === clip.status) return [];
  const failed = status === HighlightClipStatus.FAILED;
  const errorCode = failed ? (clip.errorCode ?? HighlightErrorCode.HIGHLIGHT_RENDER_FAILED) : null;
  return [{ id: clip.id, status, errorCode }];
}

/**
 * What FINALIZE changes: every clip gets a final status, and the ready clips take the best of the
 * ranks that exist. Ranks are only moved between clips, so no new number appears.
 */
export function planHighlightFinalize(
  clips: readonly HighlightFinalizeClip[],
): HighlightFinalizePlan {
  const settled = clips.map((clip) => ({ clip, status: settledStatus(clip) }));
  const ranks = clips.map((clip) => clip.rank).sort((left, right) => left - right);
  const ordered = [...settled].sort(
    (left, right) => group(left.status) - group(right.status) || left.clip.rank - right.clip.rank,
  );
  return {
    statusChanges: settled.flatMap((entry) => statusChange(entry.clip, entry.status)),
    rankChanges: ordered.flatMap((entry, index) => {
      const rank = ranks.at(index) ?? entry.clip.rank;
      return rank === entry.clip.rank ? [] : [{ id: entry.clip.id, rank }];
    }),
  };
}
