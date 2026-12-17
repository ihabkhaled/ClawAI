import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PlanDeepResearchLine } from '@/components/feature-access/plan-deep-research-line';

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
});
