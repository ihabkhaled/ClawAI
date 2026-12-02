import {
  HighlightErrorCode,
  type HighlightProbeResponse,
  HighlightUploadStatus,
  type HighlightUploadView,
} from '@claw/shared-types';

import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { HIGHLIGHT_UPLOAD_ABANDON_MS } from '../constants/highlight-upload.constants';
import type { HighlightUploadRow } from '../types/highlight-upload.types';
import { highlightUploadReceived } from './highlight-upload-rules.utility';

/** The upload as a route answers it. `source` is set by the caller for a READY upload only. */
export function toHighlightUploadView(
  row: HighlightUploadRow,
  source: HighlightProbeResponse | null,
): HighlightUploadView {
  return {
    id: row.id,
    status: toEnumMember(HighlightUploadStatus, row.status) ?? HighlightUploadStatus.EXPIRED,
    sizeBytes: Number(row.sizeBytes),
    chunkBytes: row.chunkBytes,
    totalChunks: row.totalChunks,
    receivedChunks: highlightUploadReceived(row.received, row.totalChunks),
    errorCode: row.failureCode === null ? null : toEnumMember(HighlightErrorCode, row.failureCode),
    source,
    expiresAt: new Date(row.updatedAt.getTime() + HIGHLIGHT_UPLOAD_ABANDON_MS).toISOString(),
  };
}
