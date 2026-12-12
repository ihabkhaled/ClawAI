/** Why a credit model was not used (or was used last) and the bubble says so. */
export enum CreditFallbackReason {
  CREDIT_EXHAUSTED = 'CREDIT_EXHAUSTED',
  FREE_ALLOWANCE_EXHAUSTED = 'FREE_ALLOWANCE_EXHAUSTED',
  PROMPT_TOO_EXPENSIVE = 'PROMPT_TOO_EXPENSIVE',
  MODEL_NOT_IN_FREE_ALLOWANCE = 'MODEL_NOT_IN_FREE_ALLOWANCE',
  // AUTO would have spent the user's purchased credit and an included model could answer, so the
  // paid model was skipped (ADR-161 amendment 2026-12-12).
  WOULD_SPEND_CREDIT = 'WOULD_SPEND_CREDIT',
  // No included model could answer, so the paid model ran last and used purchased credit. Said,
  // never silent.
  CREDIT_USED_NO_INCLUDED_MODEL = 'CREDIT_USED_NO_INCLUDED_MODEL',
}
