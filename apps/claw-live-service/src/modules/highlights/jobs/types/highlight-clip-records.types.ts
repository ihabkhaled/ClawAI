import type { Prisma } from '../../../../generated/prisma';
import type { HIGHLIGHT_CLIP_INCLUDE } from '../constants/highlight-clip.constants';

export type HighlightClipRow = Prisma.HighlightClipGetPayload<{
  include: typeof HIGHLIGHT_CLIP_INCLUDE;
}>;

export type HighlightClipTextChange = {
  title?: string;
  description?: string;
  tags?: string;
};

export type HighlightClipTextUpdate = {
  userId: string;
  clipId: string;
  copyVersion: number;
  change: HighlightClipTextChange;
};

/** A file of a deleted clip that still has to leave the volume. */
export type HighlightRemovableAsset = {
  id: string;
  relativePath: string;
};
