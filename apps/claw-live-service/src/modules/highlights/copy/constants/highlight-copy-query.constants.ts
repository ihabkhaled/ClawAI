import { HighlightClipStatus } from '../../../../generated/prisma';

/** A clip in one of these gets no text. */
export const HIGHLIGHT_COPY_GONE_CLIP_STATUSES: readonly HighlightClipStatus[] = [
  HighlightClipStatus.DELETED,
  HighlightClipStatus.EXPIRED,
];

export const HIGHLIGHT_COPY_CLIP_FIELDS = [
  'id',
  'rank',
  'startMs',
  'endMs',
  'category',
  'status',
  'editedByUser',
  'explanation',
] as const;
