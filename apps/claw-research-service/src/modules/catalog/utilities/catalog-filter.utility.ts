import { CATALOG_UNPROBED_FILTER, type CatalogListQueryDto } from '../dto/catalog-list-query.dto';
import type { CatalogSourcesQueryDto } from '../dto/catalog-query.dto';
import type { CatalogSourceFilter } from '../types/catalog.types';

/** The admin table's query string as a repository filter. */
export function filterOfListQuery(query: CatalogListQueryDto): CatalogSourceFilter {
  return {
    ...(query.q === undefined ? {} : { search: query.q }),
    ...(query.country === undefined ? {} : { countries: [query.country] }),
    ...(query.language === undefined ? {} : { languages: [query.language] }),
    ...(query.type === undefined ? {} : { types: [query.type] }),
    ...(query.verdict === undefined || query.verdict === CATALOG_UNPROBED_FILTER
      ? {}
      : { verdicts: [query.verdict] }),
    ...(query.verdict === CATALOG_UNPROBED_FILTER ? { unprobed: true } : {}),
    ...(query.enabled === undefined ? {} : { enabled: query.enabled }),
  };
}

/** The internal planner query as a repository filter (only enabled sources are ever picked). */
export function filterOfSourcesQuery(query: CatalogSourcesQueryDto): CatalogSourceFilter {
  return {
    ...(query.countries === undefined ? {} : { countries: query.countries }),
    ...(query.languages === undefined ? {} : { languages: query.languages }),
    ...(query.types === undefined ? {} : { types: query.types }),
    ...(query.withFeed === true ? { withFeedOnly: true } : {}),
  };
}

/** Names of the fields a patch sets: the audit line says which fields changed, never their values. */
export function changedFieldNames(patch: object): string[] {
  return Object.entries(patch)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key)
    .sort();
}
