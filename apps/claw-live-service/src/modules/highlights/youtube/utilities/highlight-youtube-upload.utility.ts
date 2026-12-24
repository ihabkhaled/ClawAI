import {
  HIGHLIGHT_SESSION_GONE_STATUSES,
  HIGHLIGHT_STATUS_RESUME_INCOMPLETE,
} from '../constants/highlight-youtube-http.constants';
import { HighlightChunkReplyKind } from '../enums/highlight-chunk-reply-kind.enum';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import type {
  HighlightChunkReply,
  HighlightGoogleResponse,
  HighlightUploadMetadata,
} from '../types/highlight-google.types';
import type { HighlightUploadRow } from '../types/highlight-publication.types';
import {
  highlightJson,
  highlightNextOffset,
  highlightRetryAfterMs,
  toHighlightRemoteVideo,
} from './highlight-google-parse.utility';
import { highlightRefusal, isHighlightSuccessStatus } from './highlight-google-result.utility';
import { highlightTagList } from './highlight-youtube-content.utility';
import { highlightActivePublishAt } from '../../shared/utilities/highlight-active-publish-at.utility';

/**
 * A publication's frozen values as the upload sends them. A scheduled one is sent private with its
 * time: YouTube publishes it then (`status.publishAt` needs `private`).
 */
export function highlightUploadMetadata(row: HighlightUploadRow): HighlightUploadMetadata {
  const publishAt = highlightActivePublishAt(row);
  return {
    title: row.title,
    description: row.description,
    tags: highlightTagList(row.tags),
    language: row.language,
    privacyStatus: publishAt === null ? row.visibility.toLowerCase() : 'private',
    ...(publishAt === null ? {} : { publishAt: publishAt.toISOString() }),
    madeForKids: row.madeForKids,
    paidPromotion: row.paidPromotion,
    syntheticMedia: row.syntheticMedia,
  };
}

/**
 * The videos.insert resource. Paid promotion is always sent: since 2026-11-16 leaving it out no
 * longer means "no".
 */
export function highlightInsertBody(metadata: HighlightUploadMetadata): Record<string, unknown> {
  return {
    snippet: {
      title: metadata.title,
      description: metadata.description,
      tags: metadata.tags,
      defaultLanguage: metadata.language,
    },
    status: {
      privacyStatus: metadata.privacyStatus,
      ...(metadata.publishAt === undefined ? {} : { publishAt: metadata.publishAt }),
      selfDeclaredMadeForKids: metadata.madeForKids,
      containsSyntheticMedia: metadata.syntheticMedia,
    },
    paidProductPlacementDetails: { hasPaidProductPlacement: metadata.paidPromotion },
  };
}

function transient(retryAfterMs: number | null): HighlightChunkReply {
  return {
    kind: HighlightChunkReplyKind.FAILED,
    failure: HighlightYoutubeFailure.TRANSIENT,
    reason: null,
    retryAfterMs,
  };
}

/** One answer to a chunk or to a status question. */
export function toHighlightChunkReply(
  response: HighlightGoogleResponse | null,
): HighlightChunkReply {
  if (response === null) return transient(null);
  const retryAfterMs = highlightRetryAfterMs(response.headers.get('retry-after'));
  if (isHighlightSuccessStatus(response.status)) {
    const video = toHighlightRemoteVideo(highlightJson(response.text));
    return video === null
      ? { kind: HighlightChunkReplyKind.UNREADABLE }
      : { kind: HighlightChunkReplyKind.COMPLETED, video };
  }
  if (response.status === HIGHLIGHT_STATUS_RESUME_INCOMPLETE) {
    const nextOffset = highlightNextOffset(response.headers.get('range'));
    return nextOffset === null
      ? transient(retryAfterMs)
      : { kind: HighlightChunkReplyKind.INCOMPLETE, nextOffset, retryAfterMs };
  }
  if (HIGHLIGHT_SESSION_GONE_STATUSES.has(response.status)) {
    return { kind: HighlightChunkReplyKind.GONE };
  }
  const { failure, reason } = highlightRefusal(response);
  return { kind: HighlightChunkReplyKind.FAILED, failure, reason, retryAfterMs };
}
