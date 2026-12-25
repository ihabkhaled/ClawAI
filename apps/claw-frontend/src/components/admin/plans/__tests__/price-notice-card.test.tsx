import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PriceNoticeCard } from '@/components/admin/plans/price-notice-card';

const mockHook = vi.fn();

vi.mock('@/hooks/plans/use-price-notice-status', () => ({
  usePriceNoticeStatus: () => mockHook(),
}));

const t = (key: string): string => key;

describe('PriceNoticeCard', () => {
  beforeEach(() => {
    mockHook.mockReset();
  });

  it('lists the lines of the status', () => {
    mockHook.mockReturnValue({
      lines: [{ id: 'notTold', text: 'Customers not told yet: 7', isWarning: false }],
      isError: false,
    });

    render(<PriceNoticeCard t={t} />);

    expect(screen.getByText('adminPlans.priceNotice.title')).toBeInTheDocument();
    expect(screen.getByText('Customers not told yet: 7')).toBeInTheDocument();
  });

  it('says when the status could not be loaded', () => {
    mockHook.mockReturnValue({ lines: [], isError: true });

    render(<PriceNoticeCard t={t} />);

    expect(screen.getByRole('alert')).toHaveTextContent('adminPlans.priceNotice.loadFailed');
  });

  it('shows nothing while loading', () => {
    mockHook.mockReturnValue({ lines: [], isError: false });

    const { container } = render(<PriceNoticeCard t={t} />);

    expect(container).toBeEmptyDOMElement();
  });
});
