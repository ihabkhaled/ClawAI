/** The counts one usage report carries; absent means the provider did not say. */
export type GrokUsageCounts = {
  readonly promptTokens?: number;
  readonly completionTokens?: number;
  readonly totalTokens?: number;
  readonly reasoningTokens?: number;
};
