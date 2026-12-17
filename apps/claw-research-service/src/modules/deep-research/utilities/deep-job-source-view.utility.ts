import { type ResearchJobSource, ResearchOwnershipLabel } from '../../../generated/prisma';
import type { DeepJobSourceView } from '../types/deep-research.types';

/**
 * What the owner reads about one source. An ownership label is shown only when it says
 * something (not UNKNOWN) and a source for the claim was recorded; otherwise it is null.
 */
export function toSourceView(row: ResearchJobSource): DeepJobSourceView {
  const labelled =
    row.ownershipLabel !== ResearchOwnershipLabel.UNKNOWN &&
    row.ownershipSource !== null &&
    row.ownershipSource !== '';
  return {
    id: row.id,
    url: row.url,
    host: row.host,
    title: row.title,
    sourceType: row.sourceType,
    language: row.language,
    readRoute: row.readRoute,
    ownershipLabel: labelled ? row.ownershipLabel : null,
    ownershipSource: labelled ? row.ownershipSource : null,
    read: row.fetched,
    failureCode: row.fetched ? null : row.failureCode,
    citationIndex: row.citationIndex,
  };
}
