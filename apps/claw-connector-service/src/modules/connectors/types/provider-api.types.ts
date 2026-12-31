/** OpenAI-compatible /v1/models response (also used by DeepSeek) */
export type OpenAIModelsResponse = {
  object: string;
  data: OpenAIModelEntry[];
};

export type OpenAIModelEntry = {
  id: string;
  object: string;
  created: number;
  owned_by: string;
};

/** Anthropic /v1/models response */
export type AnthropicModelsResponse = {
  data: AnthropicModelEntry[];
  has_more: boolean;
  first_id: string | null;
  last_id: string | null;
};

export type AnthropicModelEntry = {
  type: string;
  id: string;
  display_name: string;
  created_at: string;
  /** Third-party JSON, checked before use. */
  capabilities?: unknown;
};

/** Grok/xAI OpenAI-compatible /v1/models response */
export type GrokModelsResponse = {
  object: string;
  data: GrokModelEntry[];
};

export type GrokModelEntry = {
  id: string;
  object: string;
  created: number;
  owned_by: string;
};

/** Gemini OpenAI-compatible /models response */
export type GeminiModelsResponse = {
  object: string;
  data: GeminiModelEntry[];
};

export type GeminiModelEntry = {
  id: string;
  object: string;
  created: number;
  owned_by: string;
};

/** Ollama /api/tags response */
export type OllamaModelsResponse = {
  models: OllamaModelEntry[];
};

export type OllamaModelEntry = {
  name: string;
  model: string;
  modified_at: string;
  size: number;
  digest: string;
  /** ollama.com lists it on `/api/tags`; a local Ollama 0.20 does not. Parsed, never trusted raw. */
  capabilities?: unknown;
  details?: {
    family?: string;
    parameter_size?: string;
    quantization_level?: string;
  };
};

/** One cached `/api/show` window lookup; `tokens` undefined = the provider gave none. */
/** What one `/api/show` answer said. A fact it did not report stays undefined, never guessed. */
export type OllamaShownFacts = {
  tokens: number | undefined;
  capabilities: readonly string[] | undefined;
  /** `thinking.values` of `/api/show`; undefined when it reports none. */
  effortValues?: string[];
};

export type OllamaShowCacheEntry = OllamaShownFacts & {
  expiresAt: number;
};

// Minimal slice of a native Ollama /api/chat response — only what the tool
// probe reads. Deliberately narrow: the probe is a yes/no mechanical check and
// has no business depending on the rest of the payload.
export interface OllamaProbeChatResponse {
  message?: {
    content?: string;
    tool_calls?: Array<{ function?: { name?: string } }>;
  };
}

/**
 * One model from any OpenAI-compatible preset's list, flattened to the fields
 * the generic adapter reads (ADR-117). Every field but `id` is optional
 * because each provider reports a different subset: OpenRouter the
 * architecture, Vercel `type`/`tags`/`modalities`, Mistral `capabilities`,
 * DeepInfra `metadata.tags`, Cohere `endpoints`/`features`, Cloudflare a task.
 */
export type PresetModelListEntry = {
  id: string;
  name?: string;
  type?: string;
  tags: string[];
  contextWindow?: number;
  /** The provider-published output ceiling, when the list reports one. */
  maxOutputTokens?: number;
  inputModalities: string[];
  outputModalities: string[];
  supportedParameters: string[];
  /** OpenRouter `reasoning.supported_efforts`; absent when the listing says nothing. */
  effortValues?: string[];
  completionChat?: boolean;
  functionCalling?: boolean;
  vision?: boolean;
  endpoints?: string[];
  taskName?: string;
  active?: boolean;
  isDeprecated?: boolean;
  /** Published prices, integer micro-USD per million tokens. */
  inputCostPerMTokMicroUsd?: number;
  outputCostPerMTokMicroUsd?: number;
  cachedInputCostPerMTokMicroUsd?: number;
  audioInputCostPerMTokMicroUsd?: number;
  cachedAudioInputCostPerMTokMicroUsd?: number;
  imageOutputCostPerMTokMicroUsd?: number;
  longContextPrices?: PublishedLongContextPrices;
};

/** A listing's long-prompt tier, integer micro-USD per million tokens. */
export type PublishedLongContextPrices = {
  thresholdTokens: number;
  inputCostPerMTokMicroUsd?: number;
  cachedInputCostPerMTokMicroUsd?: number;
  outputCostPerMTokMicroUsd?: number;
};

/**
 * Google's native `GET /v1beta/models`, the one that carries token limits
 * (ai.google.dev/api/models, `Model.inputTokenLimit` / `Model.outputTokenLimit`).
 * Typed `unknown` where the value is checked before use: it is Google's JSON.
 */
export type GeminiNativeModelsResponse = {
  models?: Array<{
    name: string;
    inputTokenLimit?: unknown;
    outputTokenLimit?: unknown;
    supportedGenerationMethods?: unknown;
  }>;
};

/** The token limits the native Gemini list published for one model. */
export type GeminiNativeModelLimits = {
  maxContextTokens?: number;
  maxOutputTokens?: number;
};
