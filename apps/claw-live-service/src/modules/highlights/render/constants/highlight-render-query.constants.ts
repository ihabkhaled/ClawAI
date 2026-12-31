import { HighlightClipStatus, HighlightRenditionStatus } from '../../../../generated/prisma';

/** A clip in one of these is never rendered, written or brought back. */
export const HIGHLIGHT_GONE_CLIP_STATUSES: readonly HighlightClipStatus[] = [
  HighlightClipStatus.DELETED,
  HighlightClipStatus.EXPIRED,
];

export const HIGHLIGHT_GONE_RENDITION_STATUSES: readonly HighlightRenditionStatus[] = [
  HighlightRenditionStatus.DELETED,
  HighlightRenditionStatus.EXPIRED,
  HighlightRenditionStatus.CANCELLED,
];

export const HIGHLIGHT_RENDER_CLIP_FIELDS = [
  'id',
  'jobId',
  'rank',
  'startMs',
  'endMs',
  'status',
  'captions',
] as const;
