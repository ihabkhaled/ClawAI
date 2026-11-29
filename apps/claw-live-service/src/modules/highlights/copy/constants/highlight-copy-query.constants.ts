import { HighlightClipStatus } from '../../../../generated/prisma';

/** A clip in one of these gets no text. */
export const HIGHLIGHT_COPY_GONE_CLIP_STATUSES: readonly HighlightClipStatus[] = [
  HighlightClipStatus.DELETED,
  HighlightClipStatus.EXPIRED,
];

export const HIGHLIGHT_COPY_CLIP_SELECT = {
  id: true,
  rank: true,
  startMs: true,
  endMs: true,
  category: true,
  status: true,
  editedByUser: true,
  explanation: true,
  candidate: { select: { reason: true } },
} as const;
