import { CreditFallbackReason } from '@/enums/credit-fallback-reason.enum';

/** The translation key for the sentence each reason shows. */
export const CREDIT_FALLBACK_REASON_KEYS: Record<CreditFallbackReason, string> = {
  [CreditFallbackReason.CreditExhausted]: 'creditFallback.creditExhausted',
  [CreditFallbackReason.FreeAllowanceExhausted]: 'creditFallback.freeAllowanceExhausted',
  [CreditFallbackReason.PromptTooExpensive]: 'creditFallback.promptTooExpensive',
  [CreditFallbackReason.ModelNotInFreeAllowance]: 'creditFallback.modelNotInFreeAllowance',
  [CreditFallbackReason.WouldSpendCredit]: 'creditFallback.wouldSpendCredit',
  [CreditFallbackReason.CreditUsedNoIncludedModel]: 'creditFallback.creditUsedNoIncludedModel',
};

/** Reasons where no credit was used, so the "add credit to use it again" line applies. */
export const CREDIT_FALLBACK_TOP_UP_REASONS: ReadonlySet<CreditFallbackReason> = new Set([
  CreditFallbackReason.CreditExhausted,
  CreditFallbackReason.FreeAllowanceExhausted,
  CreditFallbackReason.PromptTooExpensive,
  CreditFallbackReason.ModelNotInFreeAllowance,
]);

/** Where the setting lives, for the link in the Ask banner. */
export const CREDIT_FALLBACK_SETTINGS_HREF = '/settings';
