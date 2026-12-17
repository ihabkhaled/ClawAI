import type { ResearchCatalogSource } from '../../../generated/prisma';
import type { CatalogSourceBrief, CatalogSourceView } from '../types/catalog.types';

export function toSourceView(row: ResearchCatalogSource): CatalogSourceView {
  return {
    id: row.id,
    domain: row.domain,
    name: row.name,
    homeUrl: row.homeUrl,
    sourceType: row.sourceType,
    countries: row.countries,
    languages: row.languages,
    ownershipLabel: row.ownershipLabel,
    ownershipSource: row.ownershipSource,
    feedUrl: row.feedUrl,
    readRoute: row.readRoute,
    lastVerdict: row.lastVerdict,
    lastProbedAt: row.lastProbedAt,
    successCount: row.successCount,
    failureCount: row.failureCount,
    enabled: row.enabled,
    isSystem: row.isSystem,
  };
}

/** What another slice sees of a source: no counters, no bookkeeping. */
export function toSourceBrief(row: ResearchCatalogSource): CatalogSourceBrief {
  return {
    id: row.id,
    domain: row.domain,
    name: row.name,
    homeUrl: row.homeUrl,
    sourceType: row.sourceType,
    countries: row.countries,
    languages: row.languages,
    ownershipLabel: row.ownershipLabel,
    ownershipSource: row.ownershipSource,
    feedUrl: row.feedUrl,
    readRoute: row.readRoute,
    lastVerdict: row.lastVerdict,
  };
}
