import { HighlightRenditionStatus, type Prisma } from '../../../../generated/prisma';

export const HIGHLIGHT_CLIP_INCLUDE = {
  renditions: {
    where: { status: { not: HighlightRenditionStatus.DELETED } },
    orderBy: [{ aspect: 'asc' }, { renderVersion: 'desc' }],
  },
  // The newest re-cut: the view says whether it is still being made, or why it failed.
  edits: { orderBy: { createdAt: 'desc' }, take: 1 },
  candidate: {
    select: { finalScore: true, votes: { orderBy: { modelPosition: 'asc' } } },
  },
  job: {
    select: {
      clipsExpireAt: true,
      resultsWipedAt: true,
      status: true,
      durationMs: true,
      sourceExpiresAt: true,
      models: { orderBy: { position: 'asc' } },
    },
  },
} satisfies Prisma.HighlightClipInclude;
