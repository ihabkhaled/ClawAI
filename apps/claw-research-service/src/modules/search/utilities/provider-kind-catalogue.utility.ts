import {
  PROVIDER_FETCH_EXTRACT_SCORE_CONFIG_KEY,
  PROVIDER_KIND_CATALOGUE,
  PROVIDER_SCORE_CONFIG_KEY,
  PROVIDER_SCORE_MAX,
  PROVIDER_SCORE_MIN,
  UNKNOWN_KIND_SCORE,
} from '../constants/provider-kinds.catalogue';
import { providerKindEngines } from './provider-kind-engines.utility';
import type {
  ProviderKindDetail,
  ProviderKindEntry,
  ProviderKindSummary,
} from '../types/provider-kind-catalogue.types';
import type { SearchProvider } from '../../../generated/prisma';

/** The catalogue entry of a kind; undefined for a kind this build does not describe. */
export function findProviderKind(kind: string): ProviderKindEntry | undefined {
  return PROVIDER_KIND_CATALOGUE.find((entry) => entry.kind === kind);
}

/** What any researcher may read: kind, label, brand, purpose. */
export function providerKindSummaries(): ProviderKindSummary[] {
  return PROVIDER_KIND_CATALOGUE.map(({ kind, label, brand, purpose }) => ({
    kind,
    label,
    brand,
    purpose,
  }));
}

/** A whole-number override from the row's public config, or undefined when absent or not usable. */
function rowScore(publicConfig: unknown, key: string): number | undefined {
  if (typeof publicConfig !== 'object' || publicConfig === null || Array.isArray(publicConfig)) {
    return undefined;
  }
  const value = new Map(Object.entries(publicConfig)).get(key);
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= PROVIDER_SCORE_MIN &&
    value <= PROVIDER_SCORE_MAX
    ? value
    : undefined;
}

/**
 * How high AUTO ranks this row: the row's own `score` (or `fetchExtractScore` for fetch/extract workflows) when it
 * has one, else the kind's catalogue default, else the old fallback for a kind with no entry.
 */
export function providerScore(
  provider: Pick<SearchProvider, 'kind' | 'publicConfig'>,
  fetchExtract: boolean,
): number {
  const entry = findProviderKind(provider.kind);
  const own = rowScore(
    provider.publicConfig,
    fetchExtract ? PROVIDER_FETCH_EXTRACT_SCORE_CONFIG_KEY : PROVIDER_SCORE_CONFIG_KEY,
  );
  if (own !== undefined) {
    return own;
  }
  if (entry === undefined) {
    return UNKNOWN_KIND_SCORE;
  }
  return fetchExtract ? entry.fetchExtractScore : entry.defaultScore;
}

/** The admin view: every entry with the engines its kind offers (only SERPAPI has any). */
export function providerKindDetails(): ProviderKindDetail[] {
  return PROVIDER_KIND_CATALOGUE.map((entry) => ({
    ...entry,
    engines: providerKindEngines(entry.kind),
  }));
}
