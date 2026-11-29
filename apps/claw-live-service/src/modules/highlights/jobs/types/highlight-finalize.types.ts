import type { HighlightClipStatus, HighlightRenditionStatus } from '../../../../generated/prisma';

export type HighlightFinalizeClip = {
  id: string;
  rank: number;
  status: HighlightClipStatus;
  errorCode: string | null;
  renditions: { status: HighlightRenditionStatus }[];
};

export type HighlightFinalizeStatusChange = {
  id: string;
  status: HighlightClipStatus;
  errorCode: string | null;
};

export type HighlightFinalizeRankChange = {
  id: string;
  rank: number;
};

export type HighlightFinalizePlan = {
  statusChanges: HighlightFinalizeStatusChange[];
  rankChanges: HighlightFinalizeRankChange[];
};
