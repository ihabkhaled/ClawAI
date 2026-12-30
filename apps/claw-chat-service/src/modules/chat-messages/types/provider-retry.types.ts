/** How the chokepoint's single retry differs from the failed attempt (ADR-125). */
export type ProviderRetryPlan = {
  /** For the log line: why the retry happens. */
  reason: string;
  /** Lower the output cap to this for the retry. */
  ceiling?: number;
  /** Remember this as the model's output ceiling. */
  learnedMaxOutputTokens?: number;
  /** Wait this long before retrying (transient rate limit). */
  delayMs?: number;
  /** Remember the model rejects this sampling parameter, and resend without it. */
  dropSamplingParameter?: string;
  /** Resend without the provider's own search, fetch and code tools (it refused one of them). */
  dropVendorTools?: boolean;
  /** Resend without the reasoning-effort field (the provider refused it). */
  dropEffort?: boolean;
};
