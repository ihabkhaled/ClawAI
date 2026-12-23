/**
 * What one model call of a run used. Token counts only: no provider, model,
 * rate or cost may ever be added (rule 37 item 22) - the totals are shown to the
 * user's own client.
 */
export type RuntimeV2StepUsage = {
  inputTokens?: number;
  outputTokens?: number;
  /** The part of `inputTokens` the provider served from its prompt cache. */
  cachedPromptTokens?: number;
};

/** Every model call of one run, added up. */
export type RuntimeV2RunTotals = {
  steps: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
};

/**
 * The totals as stored on the final answer, at `metadata.runtimeV2.runTotals`.
 * `cachedInputTokens` is only present when some step reported it.
 */
export type RuntimeV2RunTotalsMetadata = {
  steps: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
};

/** Numbers the calls of the turn being run, so a turn run twice writes the same fields. */
export type RuntimeV2StepScope = {
  readonly turnKey: string;
  taken: number;
};
