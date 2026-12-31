import type { Shape } from '@prisma/orm-postgres/components/runtime';

import type { Models } from '../../../../generated/prisma';

/** An upload record with what the owner's view needs of its rendition and account. */
export type HighlightPublicationRow = Shape<
  Models.public_HighlightPublication,
  { rendition: { '+': 'aspect' }; account: { '+': 'channelTitle' } }
>;
