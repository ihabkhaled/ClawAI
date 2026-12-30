import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DeepResearchConsentDialog } from '@/components/research/deep/deep-research-consent-dialog';
import { formatEstimatedUsd } from '@/utilities/research-governance.utility';

vi.mock('@/components/billing/portal-deep-research-price-rules', () => ({
  PortalDeepResearchPriceRules: () => <aside data-testid="deep-research-price-rules" />,
}));
vi.mock('@/components/billing/portal-pricing-stage-notice', () => ({
  PortalPricingStageNotice: () => <aside data-testid="pricing-stage-notice" />,
}));

const t = (key: string, params?: Record<string, string | number>): string =>
  `${key}${params === undefined ? '' : `|${String(params.price ?? '')}`}`;

function show(servedPriceMicroUsd: number): void {
  // Same call the start card makes with the allowance the server served.
  const price = formatEstimatedUsd(servedPriceMicroUsd, 'en');
  render(
    <DeepResearchConsentDialog
      t={t}
      locale="en"
      budget={null}
      open
      price={price}
      isStarting={false}
      onConfirm={() => undefined}
      onClose={() => undefined}
    />,
  );
}

describe('Deep research consent price (per-plan price, PLAN.md B2)', () => {
  it("asks for the plan's own served price, not the global one", () => {
    show(2_500_000);
    expect(screen.getByTestId('deep-research-consent-confirm').textContent).toContain('$2.50');
    expect(screen.getByTestId('deep-research-consent').textContent).not.toContain('$1.00');
  });

  it('shows the global price when the plan has none (the server serves that one)', () => {
    show(1_000_000);
    expect(screen.getByTestId('deep-research-consent-confirm').textContent).toContain('$1.00');
  });
});
