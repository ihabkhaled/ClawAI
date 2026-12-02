import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { HighlightPlanLimitsView } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PlanHighlightLine } from '@/components/marketing/home/plan-highlight-line';
import { PlanTierCard } from '@/components/marketing/home/plan-tier-card';
import { PricingSection } from '@/components/marketing/home/pricing-section';
import { BillingInterval } from '@/enums/billing.enum';
import { Locale } from '@/enums/locale.enum';
import { getTranslation } from '@/lib/i18n/translations';
import type { PublicPlan } from '@/types/public-pricing.types';

const locale = vi.hoisted(() => ({ value: 'en' }));

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      getTranslation(locale.value as Locale, key, params),
    locale: locale.value,
  }),
}));
vi.mock('@/hooks/display-currency/use-localized-money', () => ({
  useLocalizedMoney: () => ({ text: '$0', canonicalText: null }),
}));
vi.mock('@/hooks/marketing/use-public-pricing', () => ({
  usePublicPricing: (initial: PublicPlan[] | null) => ({
    plans: initial ?? [],
    isLoading: false,
    isError: false,
    error: null,
    interval: BillingInterval.MONTHLY,
    selectInterval: vi.fn(),
    retry: vi.fn(),
    t: (key: string) => key,
    locale: locale.value,
  }),
}));

const FREE_LIMITS: HighlightPlanLimitsView = {
  slug: 'free',
  enabled: true,
  jobsPerMonth: 10,
  jobsPerDay: 3,
  maxSourceSeconds: 1800,
  maxClips: 10,
  maxOutputHeight: 720,
  concurrentJobs: 1,
};

function plan(slug: string): PublicPlan {
  return {
    id: `plan-${slug}`,
    slug,
    name: slug === 'free' ? 'Free' : 'Pro',
    description: null,
    displayOrder: 1,
    isDefault: slug === 'free',
    isPopular: false,
    isPublic: true,
    isActive: true,
    currency: 'USD',
    isTrial: false,
    trialDurationDays: null,
    dailyTokenQuota: null,
    weeklyTokenQuota: null,
    monthlyTokenQuota: null,
    paygCreditPercentBps: 0,
    maxChatsPerDay: null,
    maxMessagesPerDay: null,
    maxWorkspaceConnections: null,
    maxContextPacks: null,
    maxMemoryItems: null,
    prices: [],
    features: [],
  };
}

afterEach(() => {
  locale.value = 'en';
});

describe('PlanHighlightLine', () => {
  it('shows one line: "10 Highlight jobs a month, videos up to 30 min"', () => {
    render(<PlanHighlightLine limits={FREE_LIMITS} />);

    expect(screen.getByTestId('plan-highlight-line')).toHaveTextContent(
      '10 Highlight jobs a month, videos up to 30 min',
    );
  });

  it('shows no line when the data is missing', () => {
    const { container } = render(<PlanHighlightLine limits={undefined} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('says Unlimited for a plan with no monthly cap', () => {
    render(<PlanHighlightLine limits={{ ...FREE_LIMITS, jobsPerMonth: null }} />);

    expect(screen.getByTestId('plan-highlight-line')).toHaveTextContent(
      'Unlimited Highlight jobs a month, videos up to 30 min',
    );
  });

  it('is read by a screen reader as the sentence, with the icon hidden', () => {
    render(<PlanHighlightLine limits={FREE_LIMITS} />);
    const line = screen.getByTestId('plan-highlight-line');

    expect(line.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(line.textContent).toBe('10 Highlight jobs a month, videos up to 30 min');
  });

  it('is written in Arabic for an Arabic visitor, and uses logical classes only', () => {
    locale.value = 'ar';
    render(<PlanHighlightLine limits={FREE_LIMITS} />);
    const line = screen.getByTestId('plan-highlight-line');

    expect(line.textContent).toBe(
      getTranslation(Locale.AR, 'highlightPlans.pricingLine', {
        jobs: getTranslation(
          Locale.AR,
          `highlightPlans.jobsPerMonth.${new Intl.PluralRules('ar').select(10)}`,
          {
            count: new Intl.NumberFormat('ar').format(10),
          },
        ),
        duration: new Intl.NumberFormat('ar', {
          style: 'unit',
          unit: 'minute',
          unitDisplay: 'short',
        }).format(30),
      }),
    );
    expect(line.innerHTML).not.toMatch(/\b(ml|mr|pl|pr)-\d|text-(left|right)/u);
    expect(line.querySelector('span')).toHaveClass('text-start');
  });

  it('keeps physical direction classes out of its source files', () => {
    const root = path.resolve(__dirname, '../../../..');
    for (const file of [
      'components/marketing/home/plan-highlight-line.tsx',
      'components/marketing/highlight-studio/highlight-studio-plan-limits.tsx',
      'components/highlights/highlight-plan-limits.tsx',
      'components/highlights/highlight-plans-compared.tsx',
    ]) {
      const source = readFileSync(path.join(root, file), 'utf8');
      expect(source, file).not.toMatch(/\b(ml|mr|pl|pr)-\d|text-(left|right)|\b(left|right)-\d/u);
    }
  });
});

describe('the pricing cards', () => {
  it('puts the Highlight line on the card of the plan the data names', () => {
    render(
      <PlanTierCard
        plan={plan('free')}
        interval={BillingInterval.MONTHLY}
        highlightLimits={FREE_LIMITS}
      />,
    );

    expect(screen.getByTestId('plan-highlight-line')).toHaveTextContent(
      '10 Highlight jobs a month',
    );
  });

  it('has no Highlight line on a card without data', () => {
    render(<PlanTierCard plan={plan('free')} interval={BillingInterval.MONTHLY} />);

    expect(screen.queryByTestId('plan-highlight-line')).not.toBeInTheDocument();
  });

  it('matches the plans by slug: a plan the policy does not list gets no line', () => {
    render(
      <PricingSection
        initialPlans={[plan('free'), plan('pro')]}
        highlightPlanLimits={[FREE_LIMITS]}
      />,
    );

    expect(screen.getAllByTestId('plan-highlight-line')).toHaveLength(1);
  });

  it('draws no Highlight line at all when the route was unreachable (null)', () => {
    render(
      <PricingSection initialPlans={[plan('free'), plan('pro')]} highlightPlanLimits={null} />,
    );

    expect(screen.queryByTestId('plan-highlight-line')).not.toBeInTheDocument();
  });
});
