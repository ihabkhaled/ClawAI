// Mirrors chat-service CreditFallbackReason: why a credit model was not used.
export enum CreditFallbackReason {
  CreditExhausted = 'CREDIT_EXHAUSTED',
  FreeAllowanceExhausted = 'FREE_ALLOWANCE_EXHAUSTED',
  PromptTooExpensive = 'PROMPT_TOO_EXPENSIVE',
  ModelNotInFreeAllowance = 'MODEL_NOT_IN_FREE_ALLOWANCE',
  // AUTO skipped a paid model that would have used purchased credit.
  WouldSpendCredit = 'WOULD_SPEND_CREDIT',
  // No free model could answer, so the paid one used some purchased credit.
  CreditUsedNoIncludedModel = 'CREDIT_USED_NO_INCLUDED_MODEL',
}
