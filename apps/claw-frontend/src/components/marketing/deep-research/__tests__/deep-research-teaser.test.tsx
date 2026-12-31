// Rule 66: the page is linked from the pages a visitor reads before it (home, features hub,
// pricing), not only from the footer, and an unreleased feature is linked from nowhere.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchTeaser } from '@/components/marketing/deep-research/deep-research-teaser';
import { DEEP_RESEARCH_MARKETING_CONTENT_BY_LOCALE } from '@/constants/deep-research-marketing-content.constants';
import { Locale } from '@/enums/locale.enum';
import type {
  DeepResearchPlanFacts,
  DeepResearchTeaserProps,
} from '@/types/deep-research-marketing.types';

vi.mock('@/components/billing/deep-research-price-rules', () => ({
  DeepResearchPriceRules: () => <aside data-testid="deep-research-price-rules" />,
}));

const state = vi.hoisted(() => ({
  launched: true,
  facts: null as DeepResearchPlanFacts | null,
  paidRule: null as object | null,
}));
vi.mock('@/lib/pricing/pricing-stage-api', () => ({
  fetchPricingStage: async () => ({ notice: true, deepResearchRule: state.paidRule }),
}));

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('@/lib/deep-research/deep-research-launch', () => ({
  isDeepResearchPubliclyLaunched: async (): Promise<boolean> => state.launched,
  getDeepResearchPlanFacts: async (): Promise<DeepResearchPlanFacts | null> => state.facts,
}));

/** The teaser is null when not launched; a span stands in so `render` always gets an element. */
async function renderTeaser(props: DeepResearchTeaserProps): Promise<React.ReactElement> {
  return (await DeepResearchTeaser(props)) ?? <span data-testid="no-teaser" />;
}

const LINKING_PAGES: ReadonlyArray<readonly [string, string]> = [
  ['app/(marketing)/page.tsx', '{await DeepResearchTeaser({ locale })}'],
  [
    'app/(marketing)/pricing/page.tsx',
    '{await DeepResearchTeaser({ locale, showPlanLine: true })}',
  ],
  [
    'components/marketing/features/features-capability-cards-section.tsx',
    '{await DeepResearchTeaser({ locale })}',
  ],
];

beforeEach(() => {
  state.launched = true;
  state.paidRule = null;
  state.facts = {
    plans: [
      { slug: 'free', name: 'Free', jobsPerMonth: 5 },
      { slug: 'pro', name: 'Pro', jobsPerMonth: null },
    ],
    overagePriceMicroUsd: 1_000_000,
  };
});

describe('DeepResearchTeaser', () => {
  it('renders nothing at all while Deep research has not launched', async () => {
    state.launched = false;
    const result = await DeepResearchTeaser({ locale: Locale.EN, showPlanLine: true });
    const { container } = render(await renderTeaser({ locale: Locale.EN, showPlanLine: true }));

    expect(result).toBeNull();
    expect(container.querySelector('section')).toBeNull();
    expect(container).toContainElement(screen.getByTestId('no-teaser'));
  });

  it.each(Object.values(Locale))(
    '%s links to the page in that language once launched',
    async (locale) => {
      const content = DEEP_RESEARCH_MARKETING_CONTENT_BY_LOCALE[locale];
      render(await renderTeaser({ locale }));

      expect(screen.getByRole('heading', { level: 2, name: content.title })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: content.teaserCta })).toHaveAttribute(
        'href',
        `/${locale}/features/deep-research`,
      );
      expect(screen.queryByText(/\$1\.00/u)).toBeNull();
    },
  );

  it('states the cancel rule beside the band', async () => {
    render(await renderTeaser({ locale: Locale.EN }));

    expect(screen.getByTestId('deep-research-price-rules')).toBeInTheDocument();
  });

  it('draws the live allowance line and price on the pricing page only', async () => {
    render(await renderTeaser({ locale: Locale.EN, showPlanLine: true }));

    expect(screen.getByText(/Free:/u)).toHaveTextContent('5 a month');
    expect(screen.getByText(/Pro:/u)).toHaveTextContent('No monthly limit');
    expect(
      screen.getByText(
        'After the included runs, buy a further run with a budget you choose; the listed price is $1.00, and what it does not spend comes back.',
      ),
    ).toBeInTheDocument();
  });

  it('draws no per-plan line once jobs are paid from credit', async () => {
    state.paidRule = { goodResultBps: 3_000, fullPriceBps: 5_000, deliveredBps: 3_000 };
    render(await renderTeaser({ locale: Locale.EN, showPlanLine: true }));

    expect(screen.queryByText(/Free:/u)).toBeNull();
    expect(screen.queryByText(/After the included runs/u)).toBeNull();
  });

  it.each(LINKING_PAGES)('%s renders the teaser', (file, usage) => {
    const source = readFileSync(path.join(process.cwd(), 'src', file), 'utf8');

    expect(source).toContain(usage);
  });
});
