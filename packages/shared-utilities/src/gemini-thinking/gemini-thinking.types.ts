export type GeminiThinkingSetting = {
  /** The `reasoning_effort` to send; absent to send none. */
  reasoningEffort?: string;
  /** Added to the provider's `max_tokens` above the answer budget; 0 for most models. */
  extraOutputTokens: number;
};

export type GeminiThinkingRule = {
  pattern: RegExp;
  effort: string;
  extraOutputTokens: number;
};
