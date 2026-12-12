import { CREDIT_FALLBACK_REASON_KEYS } from '@/constants/credit-fallback.constants';
import { CreditFallbackMode } from '@/enums/credit-fallback-mode.enum';
import { CreditFallbackReason } from '@/enums/credit-fallback-reason.enum';
import type { CreditFallbackInfo } from '@/types/picked-model-fallback.types';

/** The sentence key for a notice. The Ask setting words the "skipped" sentence with a link after it. */
export function creditFallbackSentenceKey(info: CreditFallbackInfo): string {
  return info.reason === CreditFallbackReason.WouldSpendCredit &&
    info.mode === CreditFallbackMode.Ask
    ? 'creditFallback.wouldSpendCreditAsk'
    : CREDIT_FALLBACK_REASON_KEYS[info.reason];
}

/** True when the notice links to the setting: only the Ask banner (and a credit-used note) does. */
export function creditFallbackShowsSettingsLink(info: CreditFallbackInfo): boolean {
  return (
    info.mode === CreditFallbackMode.Ask &&
    (info.reason === CreditFallbackReason.WouldSpendCredit ||
      info.reason === CreditFallbackReason.CreditUsedNoIncludedModel)
  );
}
