import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useBillingPage } from '@/hooks/billing/use-billing-page';
import { useFreeCreditNotice } from '@/hooks/billing/use-free-credit-notice';

vi.mock('@/hooks/billing/use-free-credit-notice', () => ({ useFreeCreditNotice: vi.fn() }));
vi.mock('@/hooks/plans/use-entitlements', () => ({
  useEntitlements: () => ({
    entitlements: { plan: { slug: 'free', isTrialExpired: true }, planTerms: null },
  }),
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
vi.mock('@/hooks/billing/use-billing-view-state', () => ({ useBillingViewState: () => ({}) }));
vi.mock('@/hooks/billing/use-cancel-subscription', () => ({
  useCancelSubscription: () => ({ isCancelPending: true, isEndNowPending: true }),
}));
vi.mock('@/hooks/billing/use-current-subscription', () => ({
  useCurrentSubscription: () => ({ subscription: null }),
}));
vi.mock('@/hooks/billing/use-payment-methods', () => ({
  usePaymentMethods: () => ({ gatewaySession: null }),
}));
vi.mock('@/hooks/billing/use-plan-change', () => ({
  usePlanChange: () => ({ gatewaySession: null }),
}));
vi.mock('@/hooks/billing/use-start-checkout', () => ({
  useStartCheckout: () => ({ gatewaySession: null }),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));

describe('useBillingPage credit notice', () => {
  it('knows a user on the default (free) plan, which has no assigned plan', () => {
    renderHook(() => useBillingPage());
    expect(useFreeCreditNotice).toHaveBeenCalledWith({ planSlug: 'free', wallet: null });
  });

  it('hands the page the ended trial, so the notice cannot promise free chat', () => {
    const { result } = renderHook(() => useBillingPage());
    expect(result.current.isTrialEnded).toBe(true);
  });
});
