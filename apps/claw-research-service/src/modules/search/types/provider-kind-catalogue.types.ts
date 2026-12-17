import type { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';

/** What a provider row of this kind is for. */
export type ProviderKindPurpose = 'SEARCH' | 'PLATFORM_READ';

/** Does the kind need a key? OPTIONAL: it works without one (SearXNG) or borrows one (Ollama web). */
export type ProviderKeyRequirement = 'REQUIRED' | 'OPTIONAL';

/** One `publicConfig` field a kind accepts, as the admin form needs to draw and check it. */
export type ProviderConfigField = {
  key: string;
  type: 'boolean' | 'integer' | 'string' | 'enum' | 'object';
  min?: number;
  max?: number;
  /** The values of an `enum` field. */
  options?: readonly string[];
};

/** One engine a SERPAPI row may use, with the parameters its public documentation lists. */
export type ProviderKindEngine = {
  engine: string;
  label: string;
  queryParam: string;
  resultsKey: string;
  pagingStyle: string;
  supportsCountry: boolean;
  supportsLanguage: boolean;
};

/** The one place a provider kind is described. */
export type ProviderKindEntry = {
  kind: SearchProviderKind;
  label: string;
  /** The short brand name evidence and tool lines use; the same in every language. */
  brand: string;
  defaultBaseUrl: string;
  key: ProviderKeyRequirement;
  purpose: ProviderKindPurpose;
  /** Ranking default when AUTO picks a primary; a row's `publicConfig.score` replaces it. */
  defaultScore: number;
  /** The same for fetch/extract workflows; a row's `publicConfig.fetchExtractScore` replaces it. */
  fetchExtractScore: number;
  fields: readonly ProviderConfigField[];
};

/** What any signed-in researcher may read: enough to label a provider, nothing that helps write one. */
export type ProviderKindSummary = Pick<ProviderKindEntry, 'kind' | 'label' | 'brand' | 'purpose'>;

/** The admin view: the entry plus the engines a SERPAPI row can use. */
export type ProviderKindDetail = ProviderKindEntry & { engines: readonly ProviderKindEngine[] };
