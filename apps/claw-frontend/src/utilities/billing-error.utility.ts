import { ApiClientError } from '@/services/shared/api-client';
import type { TranslateFunction } from '@/types/i18n.types';

// invariant(unit): refundable charges are priced in currencies with two decimal places.
const REFUND_MINOR_UNITS_PER_MAJOR = 100;

export function resolveBillingErrorMessage(
  error: unknown,
  t: TranslateFunction,
  fallback: string,
): string {
  if (!(error instanceof ApiClientError)) {
    return fallback;
  }

  switch (error.code) {
    case 'SUBSCRIPTION_ALREADY_ACTIVE':
      return t('billing.errors.SUBSCRIPTION_ALREADY_ACTIVE');
    case 'PLAN_CHANGE_INTERVAL_MISMATCH':
      return t('billing.errors.PLAN_CHANGE_INTERVAL_MISMATCH');
    case 'PLAN_NOT_PURCHASABLE':
      return t('billing.errors.PLAN_NOT_PURCHASABLE');
    case 'PAYMENT_NOT_VERIFIED':
      return t('billing.errors.PAYMENT_NOT_VERIFIED');
    case 'PAYMENT_METHOD_UNAVAILABLE':
      return t('billing.errors.PAYMENT_METHOD_UNAVAILABLE');
    case 'SUBSCRIPTION_NOT_FOUND':
      return t('billing.errors.SUBSCRIPTION_NOT_FOUND');
    // Pay-as-you-go connector credit. Four codes with four different messages,
    // because collapsing them would tell a user whose balance is fine that they
    // are out of money — and PAYG_PRICING_UNAVAILABLE is OUR outage, so its copy
    // says "temporarily unavailable" and never blames the wallet.
    case 'PAYG_CREDIT_EXHAUSTED':
      return t('billing.errors.PAYG_CREDIT_EXHAUSTED');
    case 'PAYG_PROMPT_TOO_EXPENSIVE':
      return t('billing.errors.PAYG_PROMPT_TOO_EXPENSIVE');
    case 'PAYG_MODEL_UNPRICED':
      return t('billing.errors.PAYG_MODEL_UNPRICED');
    case 'PLAN_CALL_LIMIT_EXCEEDED':
      return t('billing.errors.PLAN_CALL_LIMIT_EXCEEDED');
    case 'PAYG_PRICING_UNAVAILABLE':
      return t('billing.errors.PAYG_PRICING_UNAVAILABLE');
    case 'PAYG_FREE_ALLOWANCE_EXHAUSTED':
      return t('billing.errors.PAYG_FREE_ALLOWANCE_EXHAUSTED');
    case 'PAYG_MODEL_NOT_IN_FREE_ALLOWANCE':
      return t('billing.errors.PAYG_MODEL_NOT_IN_FREE_ALLOWANCE');
    case 'CREDIT_PACKAGE_NOT_FOUND':
      return t('billing.errors.CREDIT_PACKAGE_NOT_FOUND');
    case 'CREDIT_PACKAGE_INACTIVE':
      return t('billing.errors.CREDIT_PACKAGE_INACTIVE');
    case 'CREDIT_ADJUSTMENT_REASON_REQUIRED':
      return t('billing.errors.CREDIT_ADJUSTMENT_REASON_REQUIRED');
    case 'REFUND_EXCEEDS_UNSPENT_CREDIT':
      // Minor units of the payment's currency; the screen that asked already shows which one.
      return t('billing.errors.REFUND_EXCEEDS_UNSPENT_CREDIT', {
        amount: ((error.max ?? 0) / REFUND_MINOR_UNITS_PER_MAJOR).toFixed(2),
      });
    case 'REFUND_CREDIT_BALANCE_UNAVAILABLE':
      return t('billing.errors.REFUND_CREDIT_BALANCE_UNAVAILABLE');
    case 'REFUND_OUTCOME_UNKNOWN':
      return t('billing.errors.REFUND_OUTCOME_UNKNOWN');
    case 'REFUND_CHECK_GATEWAY_DASHBOARD':
      return t('billing.errors.REFUND_CHECK_GATEWAY_DASHBOARD');
    case 'REFUND_IN_PROGRESS':
      return t('billing.errors.REFUND_IN_PROGRESS');
    case 'REFUND_NOT_UNKNOWN':
      return t('billing.errors.REFUND_NOT_UNKNOWN');
    case 'REFUND_REFERENCE_IN_USE':
      return t('billing.errors.REFUND_REFERENCE_IN_USE');
    default:
      return fallback;
  }
}
