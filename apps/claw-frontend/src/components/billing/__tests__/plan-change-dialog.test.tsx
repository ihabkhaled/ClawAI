import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PlanChangeDialog } from '@/components/billing/plan-change-dialog';
import { DISABLED_PLAN_FEATURE_GATES } from '@/constants';
import { BillingGateway, BillingInterval } from '@/enums/billing.enum';
import type { PlanChangeDialogProps } from '@/types/billing-component.types';
import type { BillingPlan, ProrationQuoteView } from '@/types/billing.types';

vi.mock('@/hooks/display-currency/use-localized-money', () => ({
  useLocalizedMoney: (minor: number) => ({
    text: `$${(minor / 100).toFixed(2)}`,
    canonicalText: null,
  }),
}));
vi.mock('@/components/billing/portal-pricing-stage-notice', () => ({
  PortalPricingStageNotice: () => null,
}));
vi.mock('@/components/billing/proration-breakdown', () => ({
  ProrationBreakdown: () => <p>quote</p>,
}));

const t = (key: string, params?: Record<string, string | number>): string =>
  params?.amount === undefined ? key : `${key}:${String(params.amount)}`;

const plan: BillingPlan = {
  id: 'pro',
  slug: 'pro',
  name: 'Pro',
  description: null,
  displayOrder: 1,
  isDefault: false,
  prices: [
    {
      billingInterval: BillingInterval.MONTHLY,
      currency: 'USD',
      amountMinor: 2000,
      planPriceVersionId: 'monthly',
    },
    {
      billingInterval: BillingInterval.YEARLY,
      currency: 'USD',
      amountMinor: 19_200,
      planPriceVersionId: 'yearly',
    },
  ],
  dailyTokenQuota: 1,
  weeklyTokenQuota: null,
  monthlyTokenQuota: null,
  maxChatsPerDay: null,
  maxMessagesPerDay: null,
  maxWorkspaceConnections: null,
  maxContextPacks: null,
  maxMemoryItems: null,
  featureGates: DISABLED_PLAN_FEATURE_GATES,
  features: [],
  paygCreditPercentBps: 0,
};

const quote: ProrationQuoteView = {
  quoteId: 'quote-1',
  targetPlanSlug: 'pro',
  currency: 'USD',
  unusedCurrentCreditMinor: 0,
  targetRemainingChargeMinor: 2000,
  amountDueMinor: 2000,
  isScheduledForPeriodEnd: false,
  scheduledEffectiveAt: null,
  expiresAt: '2027-01-01T00:00:00.000Z',
};

const show = (over: Partial<PlanChangeDialogProps> = {}): void => {
  render(
    <PlanChangeDialog
      open
      onOpenChange={vi.fn()}
      targetPlan={plan}
      interval={BillingInterval.YEARLY}
      isQuoteRequired={false}
      errorMessage={null}
      quote={null}
      gateway={BillingGateway.PAYPAL}
      gateways={
        [
          { gateway: BillingGateway.PAYPAL, settlementCurrency: null },
        ] as unknown as PlanChangeDialogProps['gateways']
      }
      onGatewayChange={vi.fn()}
      onConfirm={vi.fn()}
      isQuoting={false}
      isConfirming={false}
      t={t}
      locale="en"
      {...over}
    />,
  );
};

const confirm = (): HTMLElement =>
  screen.getByRole('button', { name: 'billing.planChange.confirm' });

describe('PlanChangeDialog', () => {
  it('names the price and the billing period before a first purchase', () => {
    show();

    expect(screen.getByText('$192.00')).toBeInTheDocument();
    expect(screen.getByText('billing.interval.YEARLY')).toBeInTheDocument();
    expect(screen.getByText(/billing\.checkout\.chargedExactly:.*192/)).toBeInTheDocument();
    expect(confirm()).toBeEnabled();
  });

  it('blocks a plan change whose quote failed and says why', () => {
    show({ isQuoteRequired: true, errorMessage: 'We could not price that change.' });

    expect(screen.getByRole('alert')).toHaveTextContent('We could not price that change.');
    expect(confirm()).toBeDisabled();
    expect(screen.queryByText('$192.00')).toBeNull();
  });

  it('lets a quoted plan change through and shows the quote, not the list price', () => {
    show({ isQuoteRequired: true, quote });

    expect(screen.getByText('quote')).toBeInTheDocument();
    expect(screen.queryByText('$192.00')).toBeNull();
    expect(confirm()).toBeEnabled();
  });
});
