import type { HighlightPlanLimitsView } from '@claw/shared-types';
import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HighlightStudioOverviewPage } from '@/components/marketing/highlight-studio/highlight-studio-overview-page';
import { HighlightStudioPlanLimits } from '@/components/marketing/highlight-studio/highlight-studio-plan-limits';
import { HIGHLIGHT_STUDIO_SECTION_IDS } from '@/constants/highlight-studio-marketing.constants';
import { Locale } from '@/enums/locale.enum';
import { getTranslation } from '@/lib/i18n/translations';
import { planNamesBySlug } from '@/utilities/highlight-plan-limits.utility';

const requestLocale = vi.hoisted(() => ({ value: 'en' }));
const fetchers = vi.hoisted(() => ({ limits: vi.fn(), catalog: vi.fn() }));

vi.mock('next/headers', () => ({
  headers: async (): Promise<Headers> => new Headers({ 'x-claw-locale': requestLocale.value }),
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
vi.mock('next/image', () => ({
  default: ({
    priority: _priority,
    alt,
    ...props
  }: React.ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean }) => (
    <img alt={alt} {...props} />
  ),
}));
vi.mock('@/components/billing/pricing-stage-notice', () => ({
  PricingStageNotice: () => <aside data-testid="pricing-stage-notice" />,
}));
vi.mock('@/lib/highlights/public-highlight-plans-api', () => ({
  fetchPublicHighlightPlanLimits: fetchers.limits,
}));
vi.mock('@/lib/pricing/public-pricing-api', () => ({
  fetchPublicPricingCatalog: fetchers.catalog,
}));

function plan(overrides: Partial<HighlightPlanLimitsView>): HighlightPlanLimitsView {
  return {
    slug: 'free',
    enabled: true,
    jobsPerMonth: 10,
    jobsPerDay: 3,
    maxSourceSeconds: 1800,
    maxClips: 10,
    maxOutputHeight: 720,
    concurrentJobs: 1,
    ...overrides,
  };
}

const PLANS = [
  plan({}),
  plan({
    slug: 'pro',
    jobsPerMonth: 80,
    maxSourceSeconds: 7200,
    maxClips: 30,
    maxOutputHeight: 1080,
  }),
  plan({ slug: 'scale', jobsPerMonth: null, maxSourceSeconds: 4500 }),
];
const CATALOG = [
  { slug: 'free', name: 'Free' },
  { slug: 'pro', name: 'Pro' },
];

afterEach(() => {
  vi.clearAllMocks();
  requestLocale.value = 'en';
});

describe('HighlightStudioPlanLimits', () => {
  it('draws one card per plan with the live figures, named like the pricing page', () => {
    render(
      <HighlightStudioPlanLimits
        plans={PLANS}
        names={planNamesBySlug(CATALOG)}
        locale={Locale.EN}
      />,
    );

    const cards = screen.getAllByRole('listitem');
    expect(
      cards.map((card) => within(card).getByRole('heading', { level: 3 }).textContent),
    ).toEqual(['Free', 'Pro', 'Scale']);
    const pro = cards[1] as HTMLElement;
    for (const [label, value] of [
      ['Jobs a month', '80'],
      ['Jobs a day', '3'],
      ['Longest video', '2 hr'],
      ['Clips per job', '30'],
      ['Clip quality up to', '1080p'],
    ]) {
      expect(
        within(pro)
          .getByText(label as string)
          .closest('div'),
      ).toHaveTextContent(`${label as string}${value as string}`);
    }
    expect(cards[2]).toHaveTextContent('Unlimited');
    expect(cards[2]).toHaveTextContent('1 hr 15 min');
  });

  it('draws nothing at all when the numbers could not be read', () => {
    const { container } = render(
      <HighlightStudioPlanLimits plans={null} names={new Map()} locale={Locale.EN} />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('links to the pricing page in the visitor’s language, and uses logical layout only', () => {
    render(<HighlightStudioPlanLimits plans={PLANS} names={new Map()} locale={Locale.AR} />);

    expect(screen.getByRole('link')).toHaveAttribute('href', '/ar/pricing');
    expect(document.body.innerHTML).not.toMatch(/\b(ml|mr|pl|pr)-\d|text-(left|right)/u);
  });
});

async function renderPage(locale = 'en'): Promise<HTMLElement> {
  requestLocale.value = locale;
  const { container } = render(await HighlightStudioOverviewPage());
  return container;
}

describe('the public Highlight Studio page and the live limits', () => {
  it('shows the per-plan section, in the page navigation, when the route answers', async () => {
    fetchers.limits.mockResolvedValue(PLANS);
    fetchers.catalog.mockResolvedValue(CATALOG);
    const container = await renderPage('en');

    const title = getTranslation(Locale.EN, 'highlightPlans.marketing.title');
    expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    expect(container.querySelector(`#${HIGHLIGHT_STUDIO_SECTION_IDS.plans}`)).not.toBeNull();
    expect(
      screen
        .getAllByRole('link', { name: title })
        .some((link) =>
          link.getAttribute('href')?.endsWith(`#${HIGHLIGHT_STUDIO_SECTION_IDS.plans}`),
        ),
    ).toBe(true);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByTestId('pricing-stage-notice')).toBeInTheDocument();
  });

  it('renders the page WITHOUT the numbers section when the route is unreachable or 503', async () => {
    fetchers.limits.mockResolvedValue(null);
    const container = await renderPage('en');

    expect(container.querySelector(`#${HIGHLIGHT_STUDIO_SECTION_IDS.plans}`)).toBeNull();
    expect(screen.queryByTestId('highlight-plan-limits')).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    // The rest of the page is all there, and the catalog is not even asked.
    expect(screen.getByRole('heading', { level: 2, name: 'Good to know' })).toBeInTheDocument();
    expect(fetchers.catalog).not.toHaveBeenCalled();
    // No numbers on the page, so nothing to qualify.
    expect(screen.queryByTestId('pricing-stage-notice')).not.toBeInTheDocument();
  });

  it('shows what the policy says now: a changed number is a changed page', async () => {
    const monthlyJobsOf = (container: HTMLElement): string | null =>
      container.querySelector('[data-plan="free"] .editorial-comparison__fact')?.querySelector('dd')
        ?.textContent ?? null;
    fetchers.limits.mockResolvedValue([plan({ jobsPerMonth: 10 })]);
    fetchers.catalog.mockResolvedValue(CATALOG);
    const first = await renderPage('en');
    expect(monthlyJobsOf(first)).toBe('10');
    first.remove();

    fetchers.limits.mockResolvedValue([plan({ jobsPerMonth: 25 })]);
    const second = await renderPage('en');
    expect(monthlyJobsOf(second)).toBe('25');
  });

  it('falls back to the capitalized slug when the catalog cannot be read', async () => {
    fetchers.limits.mockResolvedValue(PLANS);
    fetchers.catalog.mockResolvedValue(null);
    await renderPage('en');

    expect(screen.getByRole('heading', { level: 3, name: 'Scale' })).toBeInTheDocument();
  });

  it('writes the section in the visitor’s language, not in English', async () => {
    fetchers.limits.mockResolvedValue(PLANS);
    fetchers.catalog.mockResolvedValue(CATALOG);
    await renderPage('ar');

    expect(
      screen.getByRole('heading', {
        level: 2,
        name: getTranslation(Locale.AR, 'highlightPlans.marketing.title'),
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Jobs a month')).not.toBeInTheDocument();
  });
});
