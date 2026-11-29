import {
  type HighlightPublicationFinishedPayload,
  HighlightPublicationStatus,
} from '@claw/shared-types';

import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';

/** Ids and status only: never a title, a channel or a video id. Null while not ended. */
export function toHighlightFinishedPublication(
  row: { id: string; jobId: string; clipId: string; userId: string; status: string },
  now: Date,
): HighlightPublicationFinishedPayload | null {
  const status = toEnumMember(HighlightPublicationStatus, row.status);
  const ended =
    status === HighlightPublicationStatus.PUBLISHED ||
    status === HighlightPublicationStatus.FAILED ||
    status === HighlightPublicationStatus.OUTCOME_UNKNOWN ||
    status === HighlightPublicationStatus.CANCELLED;
  if (!ended) return null;
  return {
    publicationId: row.id,
    jobId: row.jobId,
    clipId: row.clipId,
    userId: row.userId,
    status,
    timestamp: now.toISOString(),
  };
}
