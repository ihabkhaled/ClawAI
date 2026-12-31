import type { ProviderSelectionMode } from '../../../common/enums/provider-selection-mode.enum';
import type { SearchExecutionMode } from '../../../common/enums/search-execution-mode.enum';
import type { BusinessException } from '../../../common/errors/business.exception';
import type { ResearchUsageLease } from '../../../common/utilities/research-usage-lease.utility';
import type { SearchProvider } from '../../../generated/prisma';
import type { SearchProviderOutcome } from './search-execution-result.types';
import type { SearchResult } from './search.types';

export type ProviderSelection = {
  primary: SearchProvider;
  candidates: SearchProvider[];
  mode: ProviderSelectionMode;
  executionMode: SearchExecutionMode;
};

/**
 * How a research-engine query treats Google (ADR-228). `providerId` = the SERPAPI provider this query also goes
 * to; null = it must reach no SERPAPI provider. Without a route the plain cost rule decides (the admin platform
 * test, `expansion` flags).
 */
export type GoogleRoute = {
  providerId: string | null;
};

export type ProviderCallEntry = {
  provider: SearchProvider;
  outcome: SearchProviderOutcome;
  /** null = the provider contributed nothing (failed, timed out or skipped). */
  results: SearchResult[] | null;
  providerWarnings: string[];
  /** The `WEB_SEARCH` units this call holds; settled when the run ends. Null for a skipped provider. */
  lease: ResearchUsageLease | null;
  /** Set when the plan's allowance, not the provider, stopped this call. */
  refusal: BusinessException | null;
};

/** The fields of a row that say whether a call to it costs money, and whose account pays. */
export type BilledProviderRow = Pick<
  SearchProvider,
  'id' | 'kind' | 'vendor' | 'costMicroUsdPerCall'
>;
