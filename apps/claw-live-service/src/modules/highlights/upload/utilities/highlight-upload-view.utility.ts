import {
  HighlightErrorCode,
  type HighlightProbeResponse,
  HighlightUploadStatus,
  type HighlightUploadView,
} from '@claw/shared-types';

import { HIGHLIGHT_DEFAULT_PARTIAL_UPLOAD_RETENTION_HOURS } from '../../contracts/constants/highlight-policy.constants';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import {
  HIGHLIGHT_UPLOAD_ABANDON_MS,
  HIGHLIGHT_UPLOAD_HOUR_MS,
  HIGHLIGHT_UPLOAD_MAX_AGE_MS,
  HIGHLIGHT_UPLOAD_UNTOUCHED_ABANDON_MS,
} from '../constants/highlight-upload.constants';
import type { HighlightUploadRow } from '../types/highlight-upload.types';
import { highlightUploadReceived } from './highlight-upload-rules.utility';

/**
 * When the sweeper would drop this row if nothing happens. A partly received upload waits
 * `partialHours` after its last part, but never past its age limit (the longer of a day and that
 * window). One that has received nothing goes after ten minutes; everything else after an hour.
 */
function highlightUploadExpiry(
  row: HighlightUploadRow,
  received: number,
  partialHours: number,
): Date {
  if (row.status !== 'UPLOADING' || received === 0) {
    const idleMs =
      row.status === 'UPLOADING'
        ? HIGHLIGHT_UPLOAD_UNTOUCHED_ABANDON_MS
        : HIGHLIGHT_UPLOAD_ABANDON_MS;
    return new Date(row.updatedAt.getTime() + idleMs);
  }
  const keptMs = partialHours * HIGHLIGHT_UPLOAD_HOUR_MS;
  return new Date(
    Math.min(
      row.updatedAt.getTime() + keptMs,
      row.createdAt.getTime() + Math.max(HIGHLIGHT_UPLOAD_MAX_AGE_MS, keptMs),
    ),
  );
}

/** The upload as a route answers it. `source` is set by the caller for a READY upload only. */
export function toHighlightUploadView(
  row: HighlightUploadRow,
  source: HighlightProbeResponse | null,
  partialHours: number = HIGHLIGHT_DEFAULT_PARTIAL_UPLOAD_RETENTION_HOURS,
): HighlightUploadView {
  const receivedChunks = highlightUploadReceived(row.received, row.totalChunks);
  return {
    id: row.id,
    status: toEnumMember(HighlightUploadStatus, row.status) ?? HighlightUploadStatus.EXPIRED,
    sizeBytes: Number(row.sizeBytes),
    chunkBytes: row.chunkBytes,
    totalChunks: row.totalChunks,
    receivedChunks,
    errorCode: row.failureCode === null ? null : toEnumMember(HighlightErrorCode, row.failureCode),
    source,
    expiresAt: highlightUploadExpiry(row, receivedChunks.length, partialHours).toISOString(),
  };
}
