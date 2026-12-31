import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { FreeCreditNotice } from '@/components/billing/free-credit-notice';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string>) => `${key}${params?.['date'] ?? ''}`,
    locale: 'en',
  }),
}));

describe('FreeCreditNotice', () => {
  it('shows nothing when the state is unknown', () => {
    const { container } = render(<FreeCreditNotice notice={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says soon, with no date, while no date is set', () => {
    render(<FreeCreditNotice notice={{ charging: false, startDate: 0 }} />);
    expect(screen.getByText('billing.creditNotice.soon')).toBeInTheDocument();
    expect(screen.getByText('billing.creditNotice.buyLater')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('names the day the admin set', () => {
    render(<FreeCreditNotice notice={{ charging: false, startDate: 29990102 }} />);
    expect(screen.getByText('billing.creditNotice.datedJanuary 2, 2999')).toBeInTheDocument();
  });

  it('states the current rule once charging is on, never soon', () => {
    render(<FreeCreditNotice notice={{ charging: true, startDate: 29990102 }} />);
    expect(screen.getByText('billing.creditNotice.active')).toBeInTheDocument();
    expect(screen.queryByText(/soon|dated|buyLater/)).not.toBeInTheDocument();
    expect(screen.getByText('billing.creditNotice.buyNow', { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/plan?topup=open');
  });

  it('tells an account whose trial ended the truth: no free chat, no credit push, no reason', () => {
    render(<FreeCreditNotice notice={{ charging: true, startDate: 0 }} isTrialEnded />);
    expect(screen.getByText('billing.creditNotice.trialEnded')).toBeInTheDocument();
    expect(
      screen.queryByText(/staysFree|active|paidPlans|buyNow|buyLater/),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
