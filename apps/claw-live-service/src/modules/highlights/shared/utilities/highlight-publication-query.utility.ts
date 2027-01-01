import { withRelation } from '@claw/shared-utilities';

import type { PrismaModels } from '../../../../generated/prisma/client';
import type { HighlightPublicationRow } from '../types/highlight-publication-row.types';

/** What the owner's view of each upload needs beside its row, for an already filtered query. */
export async function highlightPublicationRows(
  publications: PrismaModels['HighlightPublication'],
): Promise<HighlightPublicationRow[]> {
  const rows = await publications
    .include('rendition', (rendition) => rendition.select('aspect'))
    .include('account', (account) => account.select('channelTitle'))
    .all();
  return rows.map((row) => withRelation(row, 'rendition'));
}
