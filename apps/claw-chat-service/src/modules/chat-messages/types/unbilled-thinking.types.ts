import type { LlmResponse } from './execution.types';

/** What a reply has to say about itself for its hidden thinking to be recorded. */
export type UnbilledThinkingSpend = Pick<
  LlmResponse,
  'provider' | 'model' | 'inputTokens' | 'unreportedOutputTokens'
>;

/** One provider call whose hidden thinking the platform paid for: it gave no user an answer (ADR-357). */
export type UnbilledThinkingCall = {
  userId: string;
  provider: string;
  model: string;
  thinkingTokens: number;
  /** The prompt the provider reported; it decides a long-prompt price tier. */
  promptTokens: number;
  /** True when no user paid the prompt either, so its price belongs to the cost. */
  promptPaidByPlatform?: true;
  /** The ledger context or credit surface the call ran under. */
  context: string;
  /** False when the call failed, so the user was neither charged nor counted at all. */
  answered: boolean;
};
