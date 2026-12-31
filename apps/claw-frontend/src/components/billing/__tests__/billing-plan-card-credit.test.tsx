import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PlanComparisonGrid } from '@/components/billing/plan-comparison-grid';
import { DISABLED_PLAN_FEATURE_GATES } from '@/constants';
import { BillingInterval } from '@/enums/billing.enum';
import type { BillingPlan } from '@/types/billing.types';
import type { PlanTerms } from '@/types/plan.types';

vi.mock('@/hooks/display-currency/use-localized-money', () => ({
  useLocalizedMoney: (minor: number) => ({
    text: `$${(minor / 100).toFixed(2)}`,
    canonicalText: null,
  }),
}));

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));

const t = (key: string): string => key;

const plan = (slug: string, amountMinor: number): BillingPlan => ({
  id: slug,
  slug,
  name: slug,
  description: null,
  displayOrder: 1,
  isDefault: false,
  prices: [
    {
      billingInterval: BillingInterval.MONTHLY,
      currency: 'USD',
      amountMinor,
      planPriceVersionId: `price-${slug}`,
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
  paygCreditPercentBps: 4000,
});

// Pro is the customer's plan: bought when it gave $10, priced today so that it would give $12.
const renderGrid = (planTerms: PlanTerms | null, ownPlanSlug: string | null = 'pro'): void => {
  render(
    <PlanComparisonGrid
      plans={[plan('pro', 3000), plan('team', 6000)]}
      subscription={null}
      assignedPlanSlug={null}
      ownPlanSlug={ownPlanSlug}
      planTerms={planTerms}
      interval={BillingInterval.MONTHLY}
      onSelect={vi.fn()}
      pendingPlanId={null}
      t={t}
    />,
  );
};

describe('the Free plan card', () => {
  it('shows its zero price for a billing period it has no row for', () => {
    render(
      <PlanComparisonGrid
        plans={[plan('free', 0)]}
        subscription={null}
        assignedPlanSlug={null}
        ownPlanSlug={null}
        planTerms={null}
        interval={BillingInterval.YEARLY}
        onSelect={vi.fn()}
        pendingPlanId={null}
        t={t}
      />,
    );

    expect(screen.getByText('$0.00')).toBeInTheDocument();
    expect(screen.queryByText('billing.plans.unavailableForInterval')).not.toBeInTheDocument();
  });
});

describe('the credit on the plan cards', () => {
  it('shows the credit in force on the plan the customer is on, and the active price elsewhere', () => {
    renderGrid({ priceVersion: 1, monthlyCreditMicroUsd: '10000000' });

    expect(screen.getByText('$10.00')).toBeInTheDocument();
    expect(screen.queryByText('$12.00')).not.toBeInTheDocument();
    expect(screen.getByText('$24.00')).toBeInTheDocument();
    // The percentage is the next version's, so it is not claimed for the held one.
    expect(screen.getAllByText('marketing.pricing.paygCreditRate')).toHaveLength(1);
  });

  it('shows no credit amount on that card when the terms are unknown', () => {
    renderGrid(null);

    expect(screen.queryByText('$12.00')).not.toBeInTheDocument();
    expect(screen.getByText('$24.00')).toBeInTheDocument();
    expect(screen.getAllByText('marketing.pricing.paygCreditLabel')).toHaveLength(1);
  });

  it('keeps the active price on every card for a visitor whose plan is none of them', () => {
    renderGrid(null, null);

    expect(screen.getByText('$12.00')).toBeInTheDocument();
    expect(screen.getByText('$24.00')).toBeInTheDocument();
  });
});
