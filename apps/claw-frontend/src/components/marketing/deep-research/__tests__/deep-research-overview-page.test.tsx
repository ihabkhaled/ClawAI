import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchOverviewPage } from '@/components/marketing/deep-research/deep-research-overview-page';
import { DEEP_RESEARCH_MARKETING_CONTENT_BY_LOCALE } from '@/constants/deep-research-marketing-content.constants';
import { Locale } from '@/enums/locale.enum';
import type { DeepResearchPlanFacts } from '@/types/deep-research-marketing.types';

vi.mock('@/components/billing/deep-research-price-rules', () => ({
  DeepResearchPriceRules: () => <aside data-testid="deep-research-price-rules" />,
}));

const state = vi.hoisted(() => ({
  locale: 'en',
  launched: true,
  facts: null as DeepResearchPlanFacts | null,
  stageNotice: true,
  paidRule: null as { goodResultBps: number; fullPriceBps: number; deliveredBps: number } | null,
}));
vi.mock('@/components/billing/pricing-stage-notice', () => ({
  PricingStageNotice: () => <aside data-testid="pricing-stage-notice" />,
}));
vi.mock('@/lib/pricing/pricing-stage-api', () => ({
  fetchPricingStage: async () => ({ notice: state.stageNotice, deepResearchRule: state.paidRule }),
}));

vi.mock('next/headers', () => ({
  headers: async (): Promise<Headers> => new Headers({ 'x-claw-locale': state.locale }),
}));
vi.mock('next/navigation', () => ({
  notFound: (): never => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    className,
  }: {
    children: React.ReactNode;
    href: string;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/deep-research/deep-research-launch', () => ({
  isDeepResearchPubliclyLaunched: async (): Promise<boolean> => state.launched,
  getDeepResearchPlanFacts: async (): Promise<DeepResearchPlanFacts | null> => state.facts,
}));

const english = DEEP_RESEARCH_MARKETING_CONTENT_BY_LOCALE[Locale.EN];

beforeEach(() => {
  state.locale = 'en';
  state.launched = true;
  state.facts = null;
  state.stageNotice = true;
  state.paidRule = null;
});

describe('DeepResearchOverviewPage, not launched', () => {
  it('answers 404 and renders nothing', async () => {
    state.launched = false;

    await expect(DeepResearchOverviewPage()).rejects.toThrow('NEXT_NOT_FOUND');
  });
});

describe('DeepResearchOverviewPage, launched', () => {
  it('renders one h1 and a heading for every section, with no plan section without catalogue data', async () => {
    render(await DeepResearchOverviewPage());

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    for (const title of [
      english.getsTitle,
      english.anatomyTitle,
      english.sourcesTitle,
      english.honestTitle,
      english.faqTitle,
      english.closingTitle,
    ]) {
      expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    }
    expect(screen.queryByTestId('deep-research-plan-limits')).toBeNull();
    expect(screen.queryByRole('heading', { name: english.plansTitle })).toBeNull();
  });

  it('says prices and limits are still being tuned, until an administrator hides it', async () => {
    const { unmount } = render(await DeepResearchOverviewPage());
    expect(screen.getByTestId('pricing-stage-notice')).toBeInTheDocument();
    unmount();

    state.stageNotice = false;
    render(await DeepResearchOverviewPage());
    expect(screen.queryByTestId('pricing-stage-notice')).toBeNull();
  });

  it('states the cancel rule also before the newer price rule is in force', async () => {
    render(await DeepResearchOverviewPage());

    expect(screen.getByTestId('deep-research-price-rules')).toBeInTheDocument();
  });

  it('marks the outline as an example and shows it in the visitor’s language', async () => {
    state.locale = 'de';
    render(await DeepResearchOverviewPage());
    const german = DEEP_RESEARCH_MARKETING_CONTENT_BY_LOCALE[Locale.DE];

    expect(screen.getByTestId('deep-research-report-outline')).toHaveTextContent(
      german.anatomyLabel,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(german.title);
  });

  it('draws the live allowance and the price above it from the catalogue, never from the copy', async () => {
    state.facts = {
      plans: [
        { slug: 'free', name: 'Free', jobsPerMonth: 7 },
        { slug: 'pro', name: 'Pro', jobsPerMonth: null },
        { slug: 'off', name: 'Off', jobsPerMonth: 0 },
      ],
      overagePriceMicroUsd: 2_000_000,
    };
    render(await DeepResearchOverviewPage());

    const cards = screen.getByTestId('deep-research-plan-limits');
    expect(cards).toHaveTextContent('7 a month');
    expect(screen.queryByTestId('deep-research-plan-cap')).toBeNull();
    expect(cards).not.toHaveTextContent('of research per job');
    expect(cards).toHaveTextContent(english.plansUnlimited);
    expect(cards).toHaveTextContent(english.plansNone);
    expect(
      screen.getByText(
        'After the included runs, buy a further run with a budget you choose; the listed price is $2.00, and what it does not spend comes back.',
      ),
    ).toBeInTheDocument();
  });

  it('promises no included run or flat price once jobs are paid from credit', async () => {
    state.paidRule = { goodResultBps: 3_000, fullPriceBps: 5_000, deliveredBps: 3_000 };
    state.facts = {
      plans: [{ slug: 'pro', name: 'Pro', jobsPerMonth: 7 }],
      overagePriceMicroUsd: 2_000_000,
    };
    const { container } = render(await DeepResearchOverviewPage());

    expect(screen.queryByTestId('deep-research-plan-limits')).toBeNull();
    expect(screen.queryByRole('heading', { name: english.plansTitle })).toBeNull();
    expect(screen.getByText(english.costAnswerPaid)).toBeInTheDocument();
    expect(container.textContent).not.toContain('includes a number of runs');
  });

  it('emits FAQ structured data built from the registry helper, with the visible questions', async () => {
    const { container } = render(await DeepResearchOverviewPage());
    const json = container.querySelector('script[type="application/ld+json"]')?.textContent ?? '';

    expect(json).toContain('FAQPage');
    for (const entry of english.faq) {
      expect(json).toContain(entry.question.replaceAll('"', '\\"'));
    }
    expect(json).not.toMatch(/AggregateRating|Review|Product/u);
  });

  it('links the how-we-read page, the portal and sign-up in the visitor’s locale', async () => {
    state.locale = 'ar';
    render(await DeepResearchOverviewPage());
    const hrefs = screen.getAllByRole('link').map((link) => link.getAttribute('href'));

    expect(hrefs).toContain('/ar/how-we-read-the-web');
    expect(hrefs).toContain('/ar/deep-research');
    expect(hrefs).toContain('/ar/register');
  });
});
