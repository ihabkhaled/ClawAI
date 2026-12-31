import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PaypalReturnView } from '@/components/billing/paypal-return-view';
import { BillingReturnPhase } from '@/enums/billing.enum';

const state = vi.hoisted(() => ({ phase: 'COMPLETING' }));
vi.mock('@/hooks/billing/use-paypal-return', () => ({
  usePaypalReturn: () => ({ phase: state.phase }),
}));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const show = (phase: BillingReturnPhase): void => {
  state.phase = phase;
  render(<PaypalReturnView />);
};

describe('PaypalReturnView', () => {
  it.each([
    [BillingReturnPhase.SUCCESS, 'billing.returnPage.successTitle'],
    [BillingReturnPhase.PENDING, 'billing.banner.incompleteTitle'],
    [BillingReturnPhase.ERROR, 'billing.returnPage.unconfirmedTitle'],
  ])('ends %s with its own text and a way back to billing', (phase, title) => {
    show(phase);

    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'billing.page.title' })).toHaveAttribute(
      'href',
      '/billing',
    );
  });

  it('offers no link while the payment is still being completed', () => {
    show(BillingReturnPhase.COMPLETING);

    expect(screen.queryByRole('link')).toBeNull();
  });
});
