import type {
  ResearchBlockedDomain,
  ResearchCatalogProbeRun,
  ResearchCatalogSource,
} from '../../../generated/prisma';
import type {
  CatalogBlockView,
  CatalogProbeRunView,
  CatalogSourceBrief,
  CatalogSourceView,
} from '../types/catalog.types';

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

export function toProbeRunView(row: ResearchCatalogProbeRun): CatalogProbeRunView {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    scopeCountry: row.scopeCountry,
    scopeType: row.scopeType,
    total: row.total,
    done: row.done,
    readable: row.readable,
    failed: row.failed,
    cancelRequested: row.cancelRequested,
    lastError: row.lastError,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    createdAt: row.createdAt,
  };
}

export function toBlockView(row: ResearchBlockedDomain): CatalogBlockView {
  return {
    id: row.id,
    domain: row.domain,
    reason: row.reason,
    reference: row.reference,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}
