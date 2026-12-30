import type { HighlightPlanLimitsView } from '@claw/shared-types';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HighlightPlanLimits } from '@/components/highlights/highlight-plan-limits';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { highlightPlansRepository } from '@/repositories/highlights/highlight-plans.repository';
import { publicPricingRepository } from '@/repositories/marketing/public-pricing.repository';
import { englishT, highlightConfig } from '@/utilities/__tests__/highlight-ui.fixture';

const account = vi.hoisted(() => ({ planSlug: 'plus' as string | null }));

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
// The notice has its own tests; here only its place on the screen matters.
vi.mock('@/components/billing/portal-pricing-stage-notice', () => ({
  PortalPricingStageNotice: () => <aside data-testid="pricing-stage-notice" />,
}));
vi.mock('@/hooks/plans/use-entitlements', () => ({
  useEntitlements: () => ({
    entitlements: account.planSlug === null ? null : { plan: { slug: account.planSlug } },
  }),
}));
vi.mock('@/repositories/highlights/highlight-plans.repository', () => ({
  highlightPlansRepository: { list: vi.fn() },
}));
vi.mock('@/repositories/marketing/public-pricing.repository', () => ({
  publicPricingRepository: { list: vi.fn() },
}));

function row(overrides: Partial<HighlightPlanLimitsView>): HighlightPlanLimitsView {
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

const LIMITS = highlightConfig().limits;

beforeEach(() => {
  vi.mocked(highlightPlansRepository.list).mockResolvedValue([
    row({}),
    row({ slug: 'plus', jobsPerMonth: 40, maxSourceSeconds: 4500, maxClips: 30 }),
    row({ slug: 'scale', jobsPerMonth: null, maxSourceSeconds: 14_400, maxClips: 60 }),
  ]);
  vi.mocked(publicPricingRepository.list).mockResolvedValue([
    { slug: 'free', name: 'Free' },
    { slug: 'plus', name: 'Plus' },
  ] as never);
});

afterEach(() => {
  account.planSlug = 'plus';
  vi.clearAllMocks();
});

function mount(limits = LIMITS): void {
  const Wrapper = createHighlightWrapper();
  render(
    <Wrapper>
      <HighlightPlanLimits limits={limits} />
    </Wrapper>,
  );
}

describe('HighlightPlanLimits', () => {
  it('says how many jobs are used, the longest video, the clips and the daily limit', () => {
    mount();

    const block = screen.getByTestId('highlight-plan-limits');
    expect(within(block).getByText('1 of 4 Highlight jobs used this month')).toBeInTheDocument();
    expect(within(block).getByText('Longest video: 1 hr')).toBeInTheDocument();
    expect(within(block).getByText('Up to 10 clips per job')).toBeInTheDocument();
    expect(within(block).getByText('Up to 3 jobs a day')).toBeInTheDocument();
    expect(block).toHaveAccessibleName('Your Highlight limits');
  });

  it('says there is no monthly limit when the plan has none', () => {
    mount({ ...LIMITS, jobsPerMonth: null, jobsUsedThisMonth: 5 });

    expect(
      screen.getByText('5 Highlight jobs used this month, with no monthly limit'),
    ).toBeInTheDocument();
  });

  it('draws nothing while the config is not read', () => {
    const Wrapper = createHighlightWrapper();
    const { container } = render(
      <Wrapper>
        <HighlightPlanLimits limits={undefined} />
      </Wrapper>,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('asks nothing until the comparison is opened', () => {
    mount();

    expect(highlightPlansRepository.list).not.toHaveBeenCalled();
    expect(publicPricingRepository.list).not.toHaveBeenCalled();
    const toggle = screen.getByRole('button', { name: 'Compare plans' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).not.toHaveAttribute('aria-controls');
  });

  it('opens a table of every plan, marks the current one in words, and links to /plan', async () => {
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Compare plans' }));

    const table = await screen.findByRole('table', { name: 'Highlight limits by plan' });
    expect(screen.getByTestId('pricing-stage-notice')).toBeInTheDocument();
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((tableRow) => tableRow.getAttribute('data-plan'))).toEqual([
      'free',
      'plus',
      'scale',
    ]);
    expect(within(rows[1] as HTMLElement).getByText('Your plan')).toBeInTheDocument();
    expect(rows[1]).toHaveAttribute('aria-current', 'true');
    expect(within(rows[0] as HTMLElement).queryByText('Your plan')).not.toBeInTheDocument();
    expect(rows[1]).toHaveTextContent('Plus');
    expect(rows[1]).toHaveTextContent('1 hr 15 min');
    expect(rows[2]).toHaveTextContent('Unlimited');
    expect(rows[2]).toHaveTextContent('4 hr');
    expect(screen.getByRole('button', { name: 'Compare plans' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(
      screen.getByRole('link', { name: 'See your plan and the upgrade options' }),
    ).toHaveAttribute('href', '/en/plan');
  });

  it('names a plan by its slug when the pricing catalog cannot be read', async () => {
    vi.mocked(publicPricingRepository.list).mockRejectedValue(new Error('down'));
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Compare plans' }));

    const table = await screen.findByRole('table');
    expect(within(table).getByRole('rowheader', { name: /^Scale/u })).toBeInTheDocument();
  });

  it('marks no plan when the caller’s plan has no row', async () => {
    account.planSlug = 'unlimited';
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Compare plans' }));
    await screen.findByRole('table');

    expect(screen.queryByText('Your plan')).not.toBeInTheDocument();
  });

  it('shows an error with a retry, and never a made-up table', async () => {
    vi.mocked(highlightPlansRepository.list).mockRejectedValueOnce(new Error('503'));
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Compare plans' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The plan comparison could not be loaded right now.',
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('closes again, and the figures of the open table are the ones the route sent', async () => {
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Compare plans' }));
    await screen.findByRole('table');
    await userEvent.click(screen.getByRole('button', { name: 'Compare plans' }));

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(highlightPlansRepository.list).toHaveBeenCalledTimes(1);
  });
});
