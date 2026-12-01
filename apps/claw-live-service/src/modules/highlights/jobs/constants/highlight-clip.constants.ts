import { HighlightRenditionStatus, type Prisma } from '../../../../generated/prisma';

export const HIGHLIGHT_CLIP_INCLUDE = {
  renditions: {
    where: { status: { not: HighlightRenditionStatus.DELETED } },
    orderBy: [{ aspect: 'asc' }, { renderVersion: 'desc' }],
  },
  candidate: {
    select: { finalScore: true, votes: { orderBy: { modelPosition: 'asc' } } },
  },
  job: {
    select: {
      clipsExpireAt: true,
      resultsWipedAt: true,
      models: { orderBy: { position: 'asc' } },
    },
  },
} satisfies Prisma.HighlightClipInclude;
