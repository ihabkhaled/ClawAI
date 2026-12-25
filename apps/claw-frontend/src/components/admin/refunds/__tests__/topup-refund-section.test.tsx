import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TopupRefundSection } from '@/components/admin/refunds/topup-refund-section';
import type { AdminTopupTransaction } from '@/types';

const mockHook = vi.fn();

vi.mock('@/hooks/admin/use-admin-topup-refunds', () => ({
  useAdminTopupRefunds: () => mockHook(),
}));

const row: AdminTopupTransaction = {
  id: 'charge-1',
  userId: 'user-1',
  gateway: 'PAYPAL',
  currency: 'USD',
  capturedAt: '2026-12-25T10:00:00.000Z',
  paidAmountMinor: 3000,
  refundedAmountMinor: 700,
  pendingAmountMinor: 0,
  remainingAmountMinor: 2300,
  unspentAmountMinor: 1000,
  refundableAmountMinor: 1000,
  automaticRefund: null,
};

function hook(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    transactions: [],
    total: 0,
    totalPages: 0,
    page: 1,
    pageSize: 20,
    setPage: vi.fn(),
    setPageSize: vi.fn(),
    isLoading: false,
    isError: false,
    error: null,
    retry: vi.fn(),
    t: (key: string) => key,
    ...overrides,
  };
}

describe('TopupRefundSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('says so when nobody has bought credit', () => {
    mockHook.mockReturnValue(hook());
    render(<TopupRefundSection />);
    expect(screen.getByText('adminTopupRefunds.empty')).toBeInTheDocument();
    expect(screen.queryByTestId('pagination')).not.toBeInTheDocument();
  });

  it('shows a top-up with its refunded amount and offers no way to send money', () => {
    mockHook.mockReturnValue(hook({ transactions: [row], total: 1, totalPages: 1 }));
    render(<TopupRefundSection />);
    const card = screen.getByTestId('topup-refund-card');
    expect(within(card).getByText('charge-1')).toBeInTheDocument();
    expect(card).toHaveTextContent('7.00');
    expect(within(card).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText('adminTopupRefunds.refundedInFull')).not.toBeInTheDocument();
  });

  it('warns that rows of one user share the same unused credit', () => {
    mockHook.mockReturnValue(hook({ transactions: [row], total: 1, totalPages: 1 }));
    render(<TopupRefundSection />);
    expect(screen.getByText('adminTopupRefunds.sharedCredit')).toBeInTheDocument();
  });

  it('says an amount is not known instead of showing zero', () => {
    mockHook.mockReturnValue(
      hook({
        transactions: [{ ...row, unspentAmountMinor: null, refundableAmountMinor: null }],
        total: 1,
        totalPages: 1,
      }),
    );
    render(<TopupRefundSection />);
    expect(screen.getAllByText('adminTopupRefunds.unknown')).toHaveLength(2);
  });

  it('marks a payment that was refunded in full', () => {
    mockHook.mockReturnValue(
      hook({
        transactions: [{ ...row, refundedAmountMinor: 3000, remainingAmountMinor: 0 }],
        total: 1,
        totalPages: 1,
      }),
    );
    render(<TopupRefundSection />);
    expect(screen.getByText('adminTopupRefunds.refundedInFull')).toBeInTheDocument();
  });

  it('moves to the next page', () => {
    const setPage = vi.fn();
    mockHook.mockReturnValue(hook({ transactions: [row], total: 41, totalPages: 3, setPage }));
    render(<TopupRefundSection />);
    fireEvent.click(screen.getByTestId('pagination-next'));
    expect(setPage).toHaveBeenCalledWith(2);
  });

  it('offers a retry when the list cannot be loaded', () => {
    const retry = vi.fn();
    mockHook.mockReturnValue(hook({ isError: true, error: new Error('down'), retry }));
    render(<TopupRefundSection />);
    fireEvent.click(screen.getByText('common.retry'));
    expect(retry).toHaveBeenCalledOnce();
  });
});
