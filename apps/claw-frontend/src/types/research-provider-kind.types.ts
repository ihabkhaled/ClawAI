import type {
  ResearchProviderConfigFieldType,
  ResearchProviderKeyRequirement,
  ResearchProviderPurpose,
} from '@/enums/research-provider-catalogue.enum';

/**
 * A search provider kind as research-service names it (`OLLAMA_WEB`, `SERPAPI`, ...). A string, not a list: the
 * kinds this build knows come from the served catalogue (`GET /research/search-providers/kinds`), and a kind
 * the server adds later must not break the screen.
 */
export type ResearchProviderKind = string;

/** What any researcher may read: enough to name a provider. */
export type ResearchProviderKindSummary = {
  kind: ResearchProviderKind;
  label: string;
  /** The short name evidence and tool lines use; the same in every language. */
  brand: string;
  purpose: ResearchProviderPurpose;
};

export type ResearchProviderConfigField = {
  key: string;
  type: ResearchProviderConfigFieldType;
  min?: number;
  max?: number;
  options?: readonly string[];
};

export type ResearchProviderKindEngine = {
  engine: string;
  label: string;
  queryParam: string;
  resultsKey: string;
  pagingStyle: string;
  supportsCountry: boolean;
  supportsLanguage: boolean;
};

/** The admin view: what helps write a provider. */
export type ResearchProviderKindDetail = ResearchProviderKindSummary & {
  defaultBaseUrl: string;
  key: ResearchProviderKeyRequirement;
  fields: readonly ResearchProviderConfigField[];
  engines: readonly ResearchProviderKindEngine[];
};
