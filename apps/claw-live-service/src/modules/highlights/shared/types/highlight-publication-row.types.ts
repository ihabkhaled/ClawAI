import type { Prisma } from '../../../../generated/prisma';
import type { HIGHLIGHT_PUBLICATION_INCLUDE } from '../constants/highlight-publication.constants';

export type HighlightPublicationRow = Prisma.HighlightPublicationGetPayload<{
  include: typeof HIGHLIGHT_PUBLICATION_INCLUDE;
}>;
