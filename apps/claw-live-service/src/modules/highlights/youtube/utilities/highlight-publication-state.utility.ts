import { HighlightErrorCode, HighlightVisibility } from '@claw/shared-types';

import { HighlightPublicationStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_RELEASED_LEASE } from '../constants/highlight-youtube-upload.constants';
import { HighlightProcessingVerdict } from '../enums/highlight-processing-verdict.enum';
import type { HighlightRemoteVideo } from '../types/highlight-google.types';
import type {
  HighlightPublicationPatch,
  HighlightPublicationRelease,
  HighlightStoppableRow,
  HighlightUploadedVideo,
} from '../types/highlight-publication.types';

/** YouTube gave an id for this upload, whether or not we still keep it: never send it again. */
export function wasHighlightVideoReceived(row: {
  videoId: string | null;
  videoIdRemovedAt: Date | null;
}): boolean {
  return row.videoId !== null || row.videoIdRemovedAt !== null;
}

/**
 * True when the last chunk was sent (its bytes were stored first) and no video id came back:
 * YouTube may already have the video, so nothing may send it again.
 */
export function isHighlightFinalDispatched(row: HighlightStoppableRow): boolean {
  return (
    row.videoId === null &&
    row.uploadSessionCipher !== null &&
    row.totalBytes !== null &&
    row.totalBytes > 0n &&
    row.bytesSent >= row.totalBytes
  );
}

/**
 * The columns of an ended upload. FAILED and CANCELLED free the "one upload per rendition and
 * channel" key; OUTCOME_UNKNOWN keeps it, so the same video cannot be queued again by accident.
 */
export function highlightEndedPatch(
  status: HighlightPublicationStatus,
  errorCode: HighlightErrorCode | null,
  now: Date,
): HighlightPublicationPatch {
  const frees =
    status === HighlightPublicationStatus.FAILED || status === HighlightPublicationStatus.CANCELLED;
  return {
    ...HIGHLIGHT_RELEASED_LEASE,
    status,
    errorCode,
    uploadSessionCipher: null,
    nextAttemptAt: null,
    finishedEventPendingAt: now,
    ...(frees ? { activeKey: null } : {}),
  };
}

/** Puts a claimed upload back. The session and the sent bytes stay, so it resumes. */
export function highlightReleasePatch(
  release: HighlightPublicationRelease,
): HighlightPublicationPatch {
  return {
    ...HIGHLIGHT_RELEASED_LEASE,
    status: release.waitingForQuota
      ? HighlightPublicationStatus.WAITING_QUOTA
      : HighlightPublicationStatus.QUEUED,
    errorCode: release.errorCode,
    nextAttemptAt: release.nextAttemptAt,
  };
}

/** What videos.list says. A video YouTube no longer lists counts as failed. */
export function highlightProcessingVerdict(
  video: HighlightRemoteVideo | null,
): HighlightProcessingVerdict {
  if (video === null) return HighlightProcessingVerdict.FAILED;
  if (video.uploadStatus === 'rejected') return HighlightProcessingVerdict.REJECTED;
  if (
    video.uploadStatus === 'failed' ||
    video.uploadStatus === 'deleted' ||
    video.processingStatus === 'failed' ||
    video.processingStatus === 'terminated'
  ) {
    return HighlightProcessingVerdict.FAILED;
  }
  return video.uploadStatus === 'processed' || video.processingStatus === 'succeeded'
    ? HighlightProcessingVerdict.PUBLISHED
    : HighlightProcessingVerdict.PROCESSING;
}

/** The visibility YouTube reports (account settings may force private), or null when unreadable. */
export function highlightRemoteVisibility(value: string | null): HighlightVisibility | null {
  return Object.values(HighlightVisibility).find((item) => item.toLowerCase() === value) ?? null;
}

/**
 * The columns once YouTube answered with a video id. It is then processing, unless the answer
 * already rejects it. The visibility YouTube reports replaces ours.
 */
export function highlightUploadedPatch(
  uploaded: HighlightUploadedVideo,
): HighlightPublicationPatch {
  const kept = {
    videoId: uploaded.videoId,
    videoCheckedAt: uploaded.now,
    bytesSent: uploaded.totalBytes,
    ...(uploaded.visibility === null ? {} : { visibility: uploaded.visibility }),
  };
  if (uploaded.verdict === HighlightProcessingVerdict.REJECTED) {
    return {
      ...highlightEndedPatch(
        HighlightPublicationStatus.FAILED,
        HighlightErrorCode.HIGHLIGHT_YOUTUBE_REJECTED,
        uploaded.now,
      ),
      ...kept,
    };
  }
  return {
    ...HIGHLIGHT_RELEASED_LEASE,
    ...kept,
    status: HighlightPublicationStatus.PROCESSING,
    errorCode: null,
    uploadSessionCipher: null,
    nextAttemptAt: uploaded.nextPollAt,
  };
}

/** The columns of a processing video once YouTube has decided. */
export function highlightVerdictPatch(
  verdict: HighlightProcessingVerdict,
  visibility: HighlightVisibility | null,
  now: Date,
): HighlightPublicationPatch | null {
  switch (verdict) {
    case HighlightProcessingVerdict.PROCESSING: {
      return null;
    }
    case HighlightProcessingVerdict.PUBLISHED: {
      return {
        status: HighlightPublicationStatus.PUBLISHED,
        errorCode: null,
        nextAttemptAt: null,
        publishedAt: now,
        finishedEventPendingAt: now,
        ...(visibility === null ? {} : { visibility }),
      };
    }
    case HighlightProcessingVerdict.REJECTED: {
      return highlightEndedPatch(
        HighlightPublicationStatus.FAILED,
        HighlightErrorCode.HIGHLIGHT_YOUTUBE_REJECTED,
        now,
      );
    }
    case HighlightProcessingVerdict.FAILED: {
      return highlightEndedPatch(
        HighlightPublicationStatus.FAILED,
        HighlightErrorCode.HIGHLIGHT_YOUTUBE_FAILED,
        now,
      );
    }
  }
}
