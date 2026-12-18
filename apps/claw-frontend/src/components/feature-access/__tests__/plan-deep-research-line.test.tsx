import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PlanDeepResearchLine } from '@/components/feature-access/plan-deep-research-line';
import type * as MoneyFormatterModule from '@/hooks/display-currency/use-money-formatter';

const mockFormat = vi.fn((minor: number, currency: string) => `${currency}:${String(minor)}`);
let useStub = false;

vi.mock('@/hooks/display-currency/use-money-formatter', async (importOriginal) => {
  const original = await importOriginal<typeof MoneyFormatterModule>();
  return { useMoneyFormatter: () => (useStub ? mockFormat : original.useMoneyFormatter()) };
});

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      `${key}${params === undefined ? '' : JSON.stringify(params)}`,
    locale: 'en',
  }),
}));

describe('PlanDeepResearchLine', () => {
  it('draws nothing while the catalogue serves no count', () => {
    const { container } = render(<PlanDeepResearchLine jobsPerMonth={undefined} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('draws nothing for a plan with none', () => {
    const { container } = render(<PlanDeepResearchLine jobsPerMonth={0} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('draws the count from the catalogue', () => {
    render(<PlanDeepResearchLine jobsPerMonth={5} />);

    expect(screen.getByTestId('plan-deep-research-line')).toHaveTextContent(
      'deepResearchPlan.line.limited{"count":5}',
    );
  });

  it('draws the price part once the catalogue serves it, formatted for the locale', () => {
    render(<PlanDeepResearchLine jobsPerMonth={5} overagePriceMicroUsd={1_000_000} />);

    expect(screen.getByTestId('plan-deep-research-line')).toHaveTextContent(
      /limitedWithPrice\{"count":5,"price":".*1\.00.*"\}/u,
    );
  });

  it('says unlimited for null', () => {
    render(<PlanDeepResearchLine jobsPerMonth={null} />);

    expect(screen.getByTestId('plan-deep-research-line')).toHaveTextContent(
      'deepResearchPlan.line.unlimited',
    );
  });

  it('draws the price through the display-currency formatter, from the canonical USD amount in cents', () => {
    useStub = true;
    try {
      render(<PlanDeepResearchLine jobsPerMonth={5} overagePriceMicroUsd={2_500_000} />);

      // 2,500,000 micro-USD is 250 cents of USD, the wallet's own currency: only the display changes.
      expect(mockFormat).toHaveBeenCalledWith(250, 'USD');
      expect(screen.getByTestId('plan-deep-research-line')).toHaveTextContent('"price":"USD:250"');
    } finally {
      useStub = false;
    }
  });
});

describe('PlanDeepResearchLine money cap', () => {
  it('says up to $X per job from the catalogue, never from a literal', () => {
    render(<PlanDeepResearchLine jobsPerMonth={5} maxCostMicroUsdPerJob={1_500_000} />);

    expect(screen.getByTestId('plan-deep-research-cap-line')).toHaveTextContent(
      /perJobCap\{"amount":".*1\.50.*"\}/u,
    );
  });

  it('draws no cap line when the catalogue serves none', () => {
    render(<PlanDeepResearchLine jobsPerMonth={5} />);

    expect(screen.queryByTestId('plan-deep-research-cap-line')).toBeNull();
  });

  it('draws nothing at all for a plan with no jobs, cap or not', () => {
    const { container } = render(
      <PlanDeepResearchLine jobsPerMonth={0} maxCostMicroUsdPerJob={1_000_000} />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
