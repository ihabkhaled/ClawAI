import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import BillingPage from '@/app/(portal)/billing/page';
import { BillingGateway, BillingInterval, SubscriptionStatus } from '@/enums/billing.enum';
import type * as I18nModule from '@/lib/i18n';
import { creditPageFixture, creditWalletFixture } from '@/test/fixtures/credit-page.fixture';
import type { UseBillingPageReturn } from '@/types/billing-hook.types';
import type { BillingPlan, CurrentSubscription } from '@/types/billing.types';

const mockHook = vi.fn();

// The buy card has its own tests; the page tests do not provide a query client for it.
vi.mock('@/components/billing/deep-research-buy-card', () => ({ DeepResearchBuyCard: () => null }));

// The notice has its own tests; here only its place on the screen matters.
vi.mock('@/components/billing/portal-pricing-stage-notice', () => ({
  PortalPricingStageNotice: () => <aside data-testid="pricing-stage-notice" />,
}));

vi.mock('@/hooks/billing/use-billing-page', () => ({
  useBillingPage: () => mockHook(),
}));

// The invoice list renders through DataTable, which reads its default empty
// message from the locale context. The page itself takes `t` from the mocked
// controller hook, so there is no provider in this tree.
vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof I18nModule>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const plan: BillingPlan = {
  id: 'plan-pro',
  slug: 'pro',
  name: 'Pro',
  description: 'For daily use',
  displayOrder: 2,
  isDefault: false,
  prices: [
    {
      billingInterval: BillingInterval.MONTHLY,
      currency: 'USD',
      amountMinor: 1999,
      planPriceVersionId: 'v1',
    },
  ],
  dailyTokenQuota: 100000,
  weeklyTokenQuota: null,
  monthlyTokenQuota: null,
  maxChatsPerDay: 50,
  maxMessagesPerDay: null,
  maxWorkspaceConnections: null,
  maxContextPacks: null,
  maxMemoryItems: null,
  features: [],
};

const subscription: CurrentSubscription = {
  id: 'sub-1',
  planId: 'plan-pro',
  planSlug: 'pro',
  planName: 'Pro',
  status: SubscriptionStatus.ACTIVE,
  billingInterval: BillingInterval.MONTHLY,
  currency: 'USD',
  amountMinor: 1999,
  currentPeriodStart: '2026-07-01T00:00:00.000Z',
  currentPeriodEnd: '2026-08-01T00:00:00.000Z',
  cancelAtPeriodEnd: false,
  gracePeriodEndsAt: null,
  scheduledPlanSlug: null,
  scheduledEffectiveAt: null,
};

function baseHook(overrides: Partial<UseBillingPageReturn> = {}): UseBillingPageReturn {
  return {
    t: (key: string) => key,
    subscription: { subscription: null, isLoading: false, isError: false },
    assignedPlan: null,
    isCheckoutBlocked: false,
    usage: { usage: null, isLoading: false, isError: false },
    invoices: { invoices: [], isLoading: false, isError: false },
    gateways: {
      gateways: [
        {
          gateway: BillingGateway.PAYPAL,
          mode: 'sandbox',
          publicIdentifier: 'client-id',
        },
      ],
      isLoading: false,
      isError: false,
    },
    paymentMethods: {
      methods: [],
      isLoading: false,
      isError: false,
      startSetup: vi.fn(),
      isSetupPending: false,
      remove: vi.fn(),
      pendingId: null,
      error: null,
      clearError: vi.fn(),
      gatewaySession: null,
      closeGateway: vi.fn(),
      completeGateway: vi.fn(),
    },
    isIntervalSwitchBlocked: false,
    planChange: {
      quote: null,
      requestQuote: vi.fn(),
      confirmChange: vi.fn(),
      isQuoting: false,
      isConfirming: false,
      error: null,
      clearError: vi.fn(),
      reset: vi.fn(),
      gatewaySession: null,
      closeGateway: vi.fn(),
      completeGateway: vi.fn(),
    },
    plans: { plans: [], isLoading: false, isError: false, error: null },
    checkout: {
      startCheckout: vi.fn(),
      isPending: false,
      error: null,
      clearError: vi.fn(),
      gatewaySession: null,
      closeGateway: vi.fn(),
      completeGateway: vi.fn(),
    },
    cancellation: {
      cancel: vi.fn(),
      resume: vi.fn(),
      endNow: vi.fn(),
      isCancelPending: false,
      isResumePending: false,
      isEndNowPending: false,
      error: null,
      clearError: vi.fn(),
    },
    view: {
      interval: BillingInterval.MONTHLY,
      setInterval: vi.fn(),
      gateway: BillingGateway.PAYPAL,
      setGateway: vi.fn(),
      targetPlan: null,
      openPlanChange: vi.fn(),
      closePlanChange: vi.fn(),
      isCancelOpen: false,
      setIsCancelOpen: vi.fn(),
      isEndNowOpen: false,
      setIsEndNowOpen: vi.fn(),
    },
    selectPlan: vi.fn(),
    confirmPlanSelection: vi.fn(),
    // /billing renders the connector-credit balance and the ledger beside the
    // token usage card, so the controller now composes useCreditPage.
    ownPlanSlug: null,
    planTerms: null,
    freeCreditNotice: null,
    credit: creditPageFixture(),
    ...overrides,
  } as UseBillingPageReturn;
}

describe('BillingPage', () => {
  it('says prices and limits are still being tuned', () => {
    mockHook.mockReturnValue(baseHook());
    render(<BillingPage />);
    expect(screen.getByTestId('pricing-stage-notice')).toBeInTheDocument();
  });

  beforeEach(() => {
    mockHook.mockReset();
  });

  it('shows a plan given without a subscription and offers no way to buy it again', () => {
    mockHook.mockReturnValue(
      baseHook({
        plans: { plans: [plan], isLoading: false, isError: false, error: null },
        assignedPlan: {
          slug: 'pro',
          name: 'Pro',
          limits: {},
        } as UseBillingPageReturn['assignedPlan'],
      }),
    );
    render(<BillingPage />);

    expect(screen.queryByText('billing.summary.freeTitle')).not.toBeInTheDocument();
    expect(screen.queryByText('billing.actions.cancel')).not.toBeInTheDocument();
    expect(screen.queryByText('billing.plans.selectCta')).not.toBeInTheDocument();
    expect(screen.getAllByText('billing.plans.current')).toHaveLength(2);
  });

  it('shows the credit notice it is given', () => {
    mockHook.mockReturnValue(baseHook({ freeCreditNotice: { charging: false, startDate: 0 } }));
    render(<BillingPage />);
    expect(screen.getByText('billing.creditNotice.soon')).toBeInTheDocument();
  });

  it('renders the free state rather than an error when there is no subscription', () => {
    mockHook.mockReturnValue(baseHook());
    render(<BillingPage />);
    // A free user has no subscription row. That is the normal state for most
    // accounts and must never look like a failure.
    expect(screen.getByText('billing.summary.freeTitle')).toBeInTheDocument();
  });

  it('says the plan could not be loaded and claims no plan when the read fails', () => {
    mockHook.mockReturnValue(
      baseHook({ subscription: { subscription: null, isLoading: false, isError: true } }),
    );
    render(<BillingPage />);
    expect(screen.getByRole('alert')).toHaveTextContent('billing.summary.loadError');
    expect(screen.queryByText('billing.summary.freeTitle')).not.toBeInTheDocument();
    expect(screen.queryByText('billing.summary.freeDescription')).not.toBeInTheDocument();
  });

  it('disables plan purchase and says why while the subscription is not read', () => {
    mockHook.mockReturnValue(
      baseHook({
        plans: { plans: [plan], isLoading: false, isError: false, error: null },
        isCheckoutBlocked: true,
        subscription: { subscription: null, isLoading: false, isError: true },
      }),
    );

    render(<BillingPage />);

    expect(screen.getByRole('button', { name: 'billing.plans.selectCta' })).toBeDisabled();
    // Once on the summary card, once beside the buttons it explains.
    expect(screen.getAllByText('billing.summary.loadError')).toHaveLength(2);
  });

  it('tells the credit card when the paid time ends before another reset', () => {
    const ends = new Date(Date.now() + 10 * 86_400_000).toISOString();
    const credit = creditPageFixture({ planEndsAt: ends });
    mockHook.mockReturnValue(
      baseHook({
        credit: {
          ...credit,
          wallet: { ...credit.wallet, wallet: creditWalletFixture({ grantResetsAt: ends }) },
        },
      }),
    );
    render(<BillingPage />);

    expect(screen.getByText('billing.credit.planEndsOn')).toBeInTheDocument();
  });

  it('says before any click that the billing period cannot be switched yet', () => {
    mockHook.mockReturnValue(baseHook({ isIntervalSwitchBlocked: true }));
    render(<BillingPage />);

    expect(screen.getByText('billing.interval.changeAfterPeriod')).toBeInTheDocument();
  });

  it('renders the empty plan state', () => {
    mockHook.mockReturnValue(baseHook());
    render(<BillingPage />);
    expect(screen.getByText('billing.plans.empty')).toBeInTheDocument();
  });

  it('renders the plan error state', () => {
    mockHook.mockReturnValue(
      baseHook({ plans: { plans: [], isLoading: false, isError: true, error: null } }),
    );
    render(<BillingPage />);
    expect(screen.getByRole('alert')).toHaveTextContent('billing.plans.error');
  });

  it('shows the past-due banner with its grace date', () => {
    mockHook.mockReturnValue(
      baseHook({
        subscription: {
          subscription: {
            ...subscription,
            status: SubscriptionStatus.PAST_DUE,
            gracePeriodEndsAt: '2026-08-10T00:00:00.000Z',
          },
          isLoading: false,
          isError: false,
        },
      }),
    );
    render(<BillingPage />);
    expect(screen.getByText('billing.banner.pastDueTitle')).toBeInTheDocument();
  });

  it('surfaces a checkout failure as a dismissable banner', async () => {
    const clearError = vi.fn();
    mockHook.mockReturnValue(
      baseHook({
        checkout: {
          startCheckout: vi.fn(),
          isPending: false,
          error: 'boom',
          clearError,
          gatewaySession: null,
          closeGateway: vi.fn(),
          completeGateway: vi.fn(),
        },
      }),
    );
    render(<BillingPage />);
    expect(screen.getByText('boom')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'billing.error.dismiss' }));
    expect(clearError).toHaveBeenCalledOnce();
  });

  it('routes a plan selection through the controller, not straight to a charge', async () => {
    const selectPlan = vi.fn();
    mockHook.mockReturnValue(
      baseHook({
        plans: { plans: [plan], isLoading: false, isError: false, error: null },
        selectPlan,
      }),
    );
    render(<BillingPage />);

    await userEvent.click(screen.getByRole('button', { name: 'billing.plans.selectCta' }));
    expect(selectPlan).toHaveBeenCalledWith(plan);
  });

  it('hides selection for the current plan and exposes subscription cancellation', () => {
    mockHook.mockReturnValue(
      baseHook({
        plans: { plans: [plan], isLoading: false, isError: false, error: null },
        subscription: { subscription, isLoading: false, isError: false },
      }),
    );
    render(<BillingPage />);
    expect(
      screen.queryByRole('button', { name: 'billing.plans.currentCta' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'billing.actions.cancel' })).toBeEnabled();
  });

  it('confirms immediate removal after a subscription is scheduled to end', async () => {
    const endNow = vi.fn();
    mockHook.mockReturnValue(
      baseHook({
        subscription: {
          subscription: { ...subscription, cancelAtPeriodEnd: true },
          isLoading: false,
          isError: false,
        },
        cancellation: {
          cancel: vi.fn(),
          resume: vi.fn(),
          endNow,
          isCancelPending: false,
          isResumePending: false,
          isEndNowPending: false,
          error: null,
          clearError: vi.fn(),
        },
        view: {
          ...baseHook().view,
          isEndNowOpen: true,
        },
      }),
    );
    render(<BillingPage />);

    expect(screen.getByRole('dialog')).toHaveTextContent('billing.remove.description');
    await userEvent.click(screen.getByRole('button', { name: 'billing.remove.confirm' }));
    expect(endNow).toHaveBeenCalledOnce();
  });
});
