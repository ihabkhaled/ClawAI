export const RESEARCH_TEMPLATE_STALE_MS = 60_000; // invariant(unit): templates change only when an admin edits one, so a minute is fresh

/** The "every vendor" choice of the vendor filter. */
export const RESEARCH_ALL_VENDORS_VALUE = '__all__'; // invariant(unit): a select value that is no vendor slug

/** The text key of each provider kind an admin reads (a key per kind, never built from the code). */
export const RESEARCH_PROVIDER_KIND_TEXT_KEYS: Readonly<Record<string, string>> = {
  GENERIC_HTTP: 'researchProviderTemplates.kindNames.GENERIC_HTTP',
};

/** The text key of each provider status an admin reads. */
export const RESEARCH_PROVIDER_STATUS_TEXT_KEYS: Readonly<Record<string, string>> = {
  ACTIVE: 'researchProviderTemplates.statusNames.ACTIVE',
  DISABLED: 'researchProviderTemplates.statusNames.DISABLED',
  INVALID: 'researchProviderTemplates.statusNames.INVALID',
};

/** Vendor product names: shown as written in every language. A vendor not listed here is shown with a capital first letter. */
export const RESEARCH_VENDOR_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  brave: 'Brave Search',
  dataforseo: 'DataForSEO',
  mojeek: 'Mojeek',
  serpapi: 'SerpAPI',
  serper: 'Serper',
  serpent: 'Serpent',
  apify: 'Apify',
};

/** Kinds that are product names: shown as written in every language (the other kinds read from `kindNames`). */
export const RESEARCH_PROVIDER_KIND_BRANDS: Readonly<Record<string, string>> = {
  OLLAMA_WEB: 'Ollama Web Search',
  TAVILY: 'Tavily',
  SEARXNG: 'SearXNG',
  EXA: 'Exa',
  FIRECRAWL: 'Firecrawl',
  BRAVE: 'Brave Search',
  SERPAPI: 'SerpAPI',
  ACTOR_RUN: 'Apify',
};
