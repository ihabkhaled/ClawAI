// What an administrator allows Claude to run on Anthropic's side for one turn. Every number is a registry
// setting resolved by the caller; this layer sends them and never invents a default.

export type AnthropicWebSearchPolicy = {
  /** The most searches in one turn; sent as the vendor's own `max_uses`. At least 1. */
  maxUses: number;
  allowedDomains?: readonly string[];
  blockedDomains?: readonly string[];
};

export type AnthropicWebFetchPolicy = {
  maxUses: number;
  /** Cap on the text one fetch may put into the context. */
  maxContentTokens: number;
  allowedDomains?: readonly string[];
  blockedDomains?: readonly string[];
};

export type AnthropicVendorToolPolicy = {
  webSearch?: AnthropicWebSearchPolicy;
  webFetch?: AnthropicWebFetchPolicy;
  /** Anthropic's sandbox: no internet, charts and files only. Has no vendor maximum of uses. */
  codeExecution?: boolean;
  /** Input tokens the PAYG hold reserves for each allowed search or fetch (results land in the context). */
  holdTokensPerUse: number;
  /** The most distinct sources returned to the user for one reply. */
  maxSources: number;
};

export type AnthropicWebSearchToolSpec = {
  type: string;
  name: string;
  max_uses: number;
  allowed_callers: string[];
  allowed_domains?: string[];
  blocked_domains?: string[];
};

export type AnthropicWebFetchToolSpec = {
  type: string;
  name: string;
  max_uses: number;
  max_content_tokens: number;
  allowed_callers: string[];
  allowed_domains?: string[];
  blocked_domains?: string[];
};

export type AnthropicCodeExecutionToolSpec = {
  type: string;
  name: string;
};

export type AnthropicServerToolSpec =
  AnthropicWebSearchToolSpec | AnthropicWebFetchToolSpec | AnthropicCodeExecutionToolSpec;

/** Units the vendor reports for one response (`usage.server_tool_use`). A failed search is not counted by it. */
export type AnthropicVendorToolUnits = {
  webSearchRequests: number;
  webFetchRequests: number;
  codeExecutionRequests: number;
};

export type AnthropicVendorSourceOrigin = 'web_search' | 'web_fetch' | 'citation';

/** A page the model read or cited, shown to the user. Never carries the provider's encrypted content. */
export type AnthropicVendorSource = {
  url: string;
  title: string;
  origin: AnthropicVendorSourceOrigin;
};
