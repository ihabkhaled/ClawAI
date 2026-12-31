export const GROK_PROVIDER = 'GROK';

/** xAI names the variants that never think (`grok-4-fast-non-reasoning`). */
export const GROK_NON_REASONING_MODEL = /non-reasoning/i;

export const VENDOR_WEB_SEARCH_TOOL_TYPE = 'web_search';

export const VENDOR_CODE_TOOL_TYPE = 'code_interpreter';

// invariant(money): OpenAI bills a code container by its memory size ($0.03 per 20-minute session at 1 GB, four times
// that at 4 GB), so the size is named in the request and never left to the default. Field and value as documented
// at developers.openai.com/api/docs/guides/tools-code-interpreter (read 2026-12-24).
export const OPENAI_CODE_CONTAINER_MEMORY_LIMIT = '1g';

export const VENDOR_WEB_SEARCH_CALL_ITEM = 'web_search_call';

export const VENDOR_CODE_CALL_ITEM = 'code_interpreter_call';

export const VENDOR_URL_CITATION_TYPE = 'url_citation';

// invariant(provider-limit): OpenAI refuses a web_search domain filter with more than 100 domains
// (developers.openai.com/api/docs/guides/tools-web-search, read 2026-12-24).
// invariant(provider-limit): OpenAI refuses a longer list of domains
export const OPENAI_WEB_SEARCH_MAX_DOMAINS = 100;

// invariant(provider-limit): xAI accepts at most 5 domains in a web_search filter, and not an allow
// list and an exclude list together (docs.grok.com/docs/guides/tools/search-tools, read 2026-12-24).
// invariant(provider-limit): xAI refuses a longer list of domains
export const GROK_WEB_SEARCH_MAX_DOMAINS = 5;

export const VENDOR_DOMAIN_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//u;

export const VENDOR_SOURCE_URL_PATTERN = /^https?:\/\//iu;
