// One upload as its owner sees it. The clip view (jobs) and publishing (youtube) both answer with it.

import {
  HighlightErrorCode,
  HighlightPublicationStatus,
  type HighlightPublicationView,
  HighlightRenditionAspect,
  HighlightVisibility,
} from '@claw/shared-types';

import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import type { HighlightPublicationRow } from '../types/highlight-publication-row.types';
import { highlightActivePublishAt } from './highlight-active-publish-at.utility';
import { isHighlightAutomaticUpload } from './highlight-automatic-upload.utility';

function uploadPercent(row: HighlightPublicationRow): number {
  if (row.videoId !== null) return 100;
  if (row.totalBytes === null || row.totalBytes <= 0n) return 0;
  return Math.min(100, Number((row.bytesSent * 100n) / row.totalBytes));
}

export function toHighlightPublicationView(row: HighlightPublicationRow): HighlightPublicationView {
  return {
    id: row.id,
    jobId: row.jobId,
    clipId: row.clipId,
    renditionId: row.renditionId,
    accountId: row.accountId,
    channelTitle: row.account?.channelTitle ?? null,
    aspect:
      toEnumMember(HighlightRenditionAspect, row.rendition.aspect) ??
      HighlightRenditionAspect.PORTRAIT,
    status:
      toEnumMember(HighlightPublicationStatus, row.status) ?? HighlightPublicationStatus.FAILED,
    visibility: toEnumMember(HighlightVisibility, row.visibility) ?? HighlightVisibility.PRIVATE,
    isAutomatic: isHighlightAutomaticUpload(row),
    madeForKids: row.madeForKids,
    paidPromotion: row.paidPromotion,
    syntheticMedia: row.syntheticMedia,
    videoId: row.videoId,
    videoIdRemoved: row.videoIdRemovedAt !== null,
    progressPercent: uploadPercent(row),
    errorCode: row.errorCode === null ? null : toEnumMember(HighlightErrorCode, row.errorCode),
    nextAttemptAt: row.nextAttemptAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    publishAt: highlightActivePublishAt(row)?.toISOString() ?? null,
  };
}
