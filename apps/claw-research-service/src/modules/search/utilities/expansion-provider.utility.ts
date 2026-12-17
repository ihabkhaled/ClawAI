import { SERPAPI_DEFAULT_ENGINE } from '../../../common/constants/serpapi-engines.constants';
import {
  GOOGLE_PROVIDER_KIND,
  SEARCH_EXPANSION_CONFIG_KEY,
  SEARCH_EXPANSION_PROVIDER_KINDS,
  SEARCH_PAID_EXPANSION_PROVIDER_KINDS,
  SERPAPI_ENGINE_CONFIG_KEY,
} from '../../../common/constants/search.constants';
import type { PaidExpansionBudget } from './paid-expansion-budget.utility';
import type { SearchProvider } from '../../../generated/prisma';
import type { GoogleRoute, ProviderSelection } from '../types/search-provider-selection.types';

/**
 * May this provider run an EXPANSION query (research engine B2 cost rule)?
 * `publicConfig.expansion` decides when it is a boolean (true = use, false =
 * never); otherwise the kind does (`SEARCH_EXPANSION_PROVIDER_KINDS`). The
 * primary query is unaffected: it always runs on every provider (ADR-210).
 */
export function isExpansionProvider(
  provider: Pick<SearchProvider, 'kind' | 'publicConfig'>,
): boolean {
  const config = provider.publicConfig;
  if (typeof config === 'object' && config !== null && !Array.isArray(config)) {
    const flag = new Map(Object.entries(config)).get(SEARCH_EXPANSION_CONFIG_KEY);
    if (typeof flag === 'boolean') {
      return flag;
    }
  }
  return SEARCH_EXPANSION_PROVIDER_KINDS.has(provider.kind);
}

/**
 * Is this a paid provider that may answer a LIMITED number of expansion queries a run? Exa and Firecrawl, unless
 * `publicConfig.expansion` is a boolean: that is the operator's own decision (true already makes it a full
 * expansion provider, false keeps it to the primary query).
 */
export function isPaidExpansionProvider(
  provider: Pick<SearchProvider, 'kind' | 'publicConfig'>,
): boolean {
  const config = provider.publicConfig;
  const operatorDecided =
    typeof config === 'object' &&
    config !== null &&
    !Array.isArray(config) &&
    typeof new Map(Object.entries(config)).get(SEARCH_EXPANSION_CONFIG_KEY) === 'boolean';
  return !operatorDecided && SEARCH_PAID_EXPANSION_PROVIDER_KINDS.has(provider.kind);
}

/**
 * Is this the Google provider: a SERPAPI row whose `publicConfig.engine` is missing or `google`? A SERPAPI row of
 * another engine (Yandex, Bing, ...) is an ordinary provider: no Google budget, route or paging rules apply to it.
 */
export function isGoogleProvider(provider: Pick<SearchProvider, 'kind' | 'publicConfig'>): boolean {
  if (provider.kind !== GOOGLE_PROVIDER_KIND) {
    return false;
  }
  const config = provider.publicConfig;
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    return true;
  }
  const engine = new Map(Object.entries(config)).get(SERPAPI_ENGINE_CONFIG_KEY);
  return engine === undefined || engine === SERPAPI_DEFAULT_ENGINE;
}

/**
 * The selection narrowed to expansion providers, rank order kept; null when none qualifies.
 *
 * With a Google route (research engine, ADR-228) the route alone decides SERPAPI: only the routed provider joins
 * (`providerId`), or none does (`null`); `publicConfig.expansion` no longer applies to it, because the Google
 * budget is the one control of what Google is asked. Exa and Firecrawl join only inside `paid` (a per-run turn
 * count); no other paid provider ever joins.
 */
export function narrowToExpansionProviders(
  selection: ProviderSelection,
  google?: GoogleRoute,
  paid?: PaidExpansionBudget,
): ProviderSelection | null {
  const candidates = selection.candidates.filter((provider) => {
    // Exa and Firecrawl join while the run still has paid turns for them (paid expansion, 2026-12-16).
    return google !== undefined && isGoogleProvider(provider)
      ? provider.id === google.providerId
      : isExpansionProvider(provider) ||
          (paid !== undefined && isPaidExpansionProvider(provider) && paid.tryTake(provider.id));
  });
  const primary = candidates[0];
  return primary === undefined ? null : { ...selection, primary, candidates };
}

/** The selection with every SERPAPI provider left out (a Google budget of 0); null when nothing is left. */
export function withoutGoogleProviders(selection: ProviderSelection): ProviderSelection | null {
  const candidates = selection.candidates.filter((provider) => !isGoogleProvider(provider));
  const primary = candidates[0];
  return primary === undefined ? null : { ...selection, primary, candidates };
}
