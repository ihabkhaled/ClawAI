import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useBillingPage } from '@/hooks/billing/use-billing-page';
import type { BillingPlan } from '@/types/billing.types';

const plan = { id: 'p1', slug: 'pro' } as BillingPlan;
const current = { subscription: null, isLoading: false, isError: false };
const view = {
  targetPlan: plan,
  interval: 'MONTHLY',
  gateway: 'PAYPAL',
  openPlanChange: vi.fn(),
};
const startCheckout = vi.fn();

vi.mock('@/hooks/billing/use-free-credit-notice', () => ({ useFreeCreditNotice: vi.fn() }));
vi.mock('@/hooks/plans/use-entitlements', () => ({
  useEntitlements: () => ({ entitlements: { plan: { slug: 'free' }, planTerms: null } }),
}));
vi.mock('@/hooks/credit/use-credit-page', () => ({
  useCreditPage: () => ({ wallet: { wallet: null } }),
}));
vi.mock('@/hooks/billing/use-billing-gateways', () => ({
  useBillingGateways: () => ({ gateways: [] }),
}));
vi.mock('@/hooks/billing/use-billing-invoices', () => ({ useBillingInvoices: () => ({}) }));
vi.mock('@/hooks/billing/use-billing-plans', () => ({
  useBillingPlans: () => ({ plans: [{ slug: 'free', isDefault: true }] }),
}));
vi.mock('@/hooks/billing/use-billing-usage', () => ({ useBillingUsage: () => ({}) }));
vi.mock('@/hooks/billing/use-billing-view-state', () => ({ useBillingViewState: () => view }));
vi.mock('@/hooks/billing/use-cancel-subscription', () => ({
  useCancelSubscription: () => ({ isCancelPending: true, isEndNowPending: true }),
}));
vi.mock('@/hooks/billing/use-current-subscription', () => ({
  useCurrentSubscription: () => current,
}));
vi.mock('@/hooks/billing/use-payment-methods', () => ({
  usePaymentMethods: () => ({ gatewaySession: null }),
}));
vi.mock('@/hooks/billing/use-plan-change', () => ({
  usePlanChange: () => ({ gatewaySession: null }),
}));
vi.mock('@/hooks/billing/use-start-checkout', () => ({
  useStartCheckout: () => ({ gatewaySession: null, startCheckout, clearError: vi.fn() }),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));

describe('useBillingPage with a subscription that is not read', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(current, { isLoading: false, isError: false });
  });

  it.each([{ isError: true }, { isLoading: true }])('starts no checkout when %o', (state) => {
    Object.assign(current, state);
    const { result } = renderHook(() => useBillingPage());

    act(() => {
      result.current.selectPlan(plan);
      result.current.confirmPlanSelection();
    });

    expect(result.current.isCheckoutBlocked).toBe(true);
    expect(view.openPlanChange).not.toHaveBeenCalled();
    expect(startCheckout).not.toHaveBeenCalled();
  });

  it('checks out once it is read and there is none', () => {
    const { result } = renderHook(() => useBillingPage());

    act(() => {
      result.current.selectPlan(plan);
      result.current.confirmPlanSelection();
    });

    expect(result.current.isCheckoutBlocked).toBe(false);
    expect(startCheckout).toHaveBeenCalledTimes(1);
  });
});
