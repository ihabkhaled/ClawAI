import { describe, expect, it, vi } from 'vitest';

import { ApiClientError } from '@/services/shared/api-client';
import { resolveBillingErrorMessage } from '@/utilities/billing-error.utility';

const t = (key: string): string => `translated:${key}`;

describe('resolveBillingErrorMessage', () => {
  it.each([
    'SUBSCRIPTION_ALREADY_ACTIVE',
    'PLAN_NOT_PURCHASABLE',
    'PAYMENT_NOT_VERIFIED',
    'PAYMENT_METHOD_UNAVAILABLE',
    'SUBSCRIPTION_NOT_FOUND',
    'PLAN_CHANGE_INTERVAL_MISMATCH',
  ])('translates the public billing code %s', (code) => {
    const error = new ApiClientError({
      status: 400,
      code,
      message: `billing.errors.${code}`,
    });

    expect(resolveBillingErrorMessage(error, t, 'fallback')).toBe(
      `translated:billing.errors.${code}`,
    );
  });

  it('does not expose an unknown server message', () => {
    const error = new ApiClientError({
      status: 400,
      code: 'UNKNOWN_BILLING_CODE',
      message: 'provider payload that must not reach the UI',
    });

    expect(resolveBillingErrorMessage(error, t, 'fallback')).toBe('fallback');
  });
});

describe('refunds of bought credit', () => {
  it('names the highest amount that can still be refunded', () => {
    const t = vi.fn((key: string) => key);
    const error = new ApiClientError({
      message: 'x',
      status: 409,
      code: 'REFUND_EXCEEDS_UNSPENT_CREDIT',
      max: 399,
    });

    resolveBillingErrorMessage(error, t, 'fallback');

    expect(t).toHaveBeenCalledWith('billing.errors.REFUND_EXCEEDS_UNSPENT_CREDIT', {
      amount: '3.99',
    });
  });
});
