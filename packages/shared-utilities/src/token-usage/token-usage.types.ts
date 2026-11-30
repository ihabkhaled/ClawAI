/**
 * Input shape for {@link normalizeTokenUsage}. Every count is optional because
 * a provider may omit usage entirely; the optional `*Text` fields are used to
 * estimate the missing side(s) via the CHAR_DIV_4 heuristic.
 */
export type NormalizeTokenUsageInput = {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  /**
   * Subset of `promptTokens` served from the provider's prompt cache. Absent
   * when the provider does not report caching; clamped to `promptTokens` by the
   * normalizer so a malformed response can never make the discounted part
   * larger than the whole.
   */
  cachedPromptTokens?: number;
  /**
   * Subset of `promptTokens` the provider WROTE into its prompt cache
   * (Anthropic `cache_creation_input_tokens`). Clamped to whatever of the
   * prompt is not already a cache read, so the two can never sum past it.
   */
  cacheCreationPromptTokens?: number;
  /** Subset of `promptTokens` that is audio input (Gemini). Clamped to the prompt. */
  audioPromptTokens?: number;
  /** Cached audio: part of both the cache read and the audio. Clamped to the smaller. */
  cachedAudioPromptTokens?: number;
  /**
   * Subset of `completionTokens` spent on reasoning / thinking. Clamped the
   * same way.
   */
  reasoningTokens?: number;
  promptText?: string;
  completionText?: string;
};

/**
 * Optional text fallbacks accepted by every per-provider extractor. When the
 * native response omits a count, the corresponding text is used to estimate it.
 */
export type ExtractUsageOptions = {
  promptText?: string;
  completionText?: string;
};

/**
 * Internal result of resolving a single prompt/completion side during
 * normalization: the safe token count and whether it was estimated from text.
 */
export type ResolvedTokenSide = {
  tokens: number;
  estimated: boolean;
};
