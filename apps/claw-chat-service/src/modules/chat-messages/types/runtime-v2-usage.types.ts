/**
 * What one paid model call used, as the journal reports it.
 *
 * `costMicros` is integer micro-USD and is present for a PAYG user only. The
 * token counts are the ones the provider reported for this one call. They are
 * named `turn*` on purpose: released coding agents add any `inputTokens` /
 * `outputTokens` they see to a sub-agent's spend and fail the task once it
 * passes its token budget, so those two names must not appear here.
 *
 * No provider, model, rate, ceiling or margin may ever be added: this payload is
 * shown to the user's own client (rule 37 item 22).
 */
export type RuntimeV2UsageEventDraft = {
  readonly type: 'run.usage';
  readonly payload: {
    readonly costMicros?: number;
    readonly turnInputTokens?: number;
    readonly turnOutputTokens?: number;
    readonly turnCachedInputTokens?: number;
  };
};

export type RuntimeV2CallUsage = {
  readonly costMicros?: number;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly cachedInputTokens?: number;
};
