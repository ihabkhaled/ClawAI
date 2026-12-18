import { BillingErrorCode } from '@claw/shared-types';

import type { DeepResearchWalletFacts } from '../types/deep-research.types';
import { isCreditSpendingProvider } from './credit-guard.utility';

/**
 * Whether the user's AI allowance already refuses the model that would write a Deep research report, read from the
 * wallet auth-service reports (a read, nothing is held). Only a definite "no" is an answer: anything the figures do
 * not settle is left to the reservation, which stays the one gate at the write step (ADR-082).
 *
 * It mirrors the order of auth's reservation for a credit connector (ADR-142): a CAPPED plan with no purchased
 * credit is counted first, so a spent count or a spent meter refuses whatever the grant holds; otherwise the wallet is
 * tried and the plan's free requests are the fallback. An included model, an administrator and a plan with no credit
 * metering are never refused here.
 *
 * @returns the billing code the write would be refused with, or null when the write is not known to be refused.
 */
export function writerCreditRefusal(
  provider: string,
  wallet: DeepResearchWalletFacts,
): BillingErrorCode | null {
  if (!isCreditSpendingProvider(provider) || wallet.adminBypass) {
    return null;
  }
  const allowance = wallet.freeAllowance ?? null;
  const allowanceSpent =
    allowance !== null &&
    ((allowance.remaining !== null && allowance.remaining <= 0) ||
      (allowance.meterUsedPercent !== null && allowance.meterUsedPercent >= 100));
  // With the kill switch off nothing is priced, so purchased credit pays for nothing; only a capped count is enforced.
  const purchased = wallet.meteringEnabled ? wallet.purchasedMicroUsd : 0;
  if (allowance !== null && allowance.limit !== null && purchased <= 0) {
    return allowanceSpent ? BillingErrorCode.PAYG_FREE_ALLOWANCE_EXHAUSTED : null;
  }
  if (!wallet.meteringEnabled || wallet.availableMicroUsd > 0) {
    return null;
  }
  return allowance !== null && !allowanceSpent ? null : BillingErrorCode.PAYG_CREDIT_EXHAUSTED;
}
