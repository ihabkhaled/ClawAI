import type { LlmResponse } from './execution.types';

/** The parts of a reply that say how much it thought and whether the output already counts it. */
export type ThinkingCounts = Pick<
  LlmResponse,
  'provider' | 'model' | 'outputTokens' | 'reasoningTokens' | 'unreportedOutputTokens'
>;
