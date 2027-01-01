import { PublicationStatus } from '../../../generated/prisma';
import type { PrismaModels } from '../../../generated/prisma/client';
import { PUBLIC_REVISION_WHERE } from '../constants/public-revision.constants';

/** Publications with status PUBLISHED and a public revision: what readers can see. */
export function visiblePublications(models: PrismaModels): PrismaModels['ThreadPublication'] {
  return models.ThreadPublication.where({ status: PublicationStatus.PUBLISHED }).where(
    (publication) => publication.revisions.some(PUBLIC_REVISION_WHERE),
  );
}

/** A publication readers can open, comment on and react to: published with a public revision. */
export function publicPublications(
  models: PrismaModels,
  slug: string,
): PrismaModels['ThreadPublication'] {
  return visiblePublications(models).where({ slug });
}
