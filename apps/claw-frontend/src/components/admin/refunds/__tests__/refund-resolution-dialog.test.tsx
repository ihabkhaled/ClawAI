import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RefundResolutionDialog } from '@/components/admin/refunds/refund-resolution-dialog';
import { RefundResolutionOutcome } from '@/enums/refund-resolution-outcome.enum';

const state = {
  isOpen: true,
  setIsOpen: vi.fn(),
  gatewayState: null,
  outcome: null as RefundResolutionOutcome | null,
  setOutcome: vi.fn(),
  reference: '',
  setReference: vi.fn(),
  note: '',
  setNote: vi.fn(),
  isInvalid: false,
  isPending: false,
  submit: vi.fn(),
};

vi.mock('@/hooks/admin/use-refund-resolution', () => ({
  useRefundResolution: () => state,
}));

const t = (key: string): string => key;

describe('RefundResolutionDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.outcome = null;
  });

  it('asks for a reference only when the money was refunded', () => {
    const view = render(<RefundResolutionDialog refundId="r-1" t={t} />);
    expect(screen.queryByText('adminRefunds.resolveReference')).toBeNull();

    state.outcome = RefundResolutionOutcome.REFUNDED;
    view.rerender(<RefundResolutionDialog refundId="r-1" t={t} />);

    expect(screen.getByText('adminRefunds.resolveReference')).toBeTruthy();
  });

  it('records the chosen outcome and submits', () => {
    render(<RefundResolutionDialog refundId="r-1" t={t} />);

    fireEvent.click(screen.getByLabelText('adminRefunds.resolveNotRefunded'));
    fireEvent.click(screen.getByText('adminRefunds.resolveConfirm'));

    expect(state.setOutcome).toHaveBeenCalledWith(RefundResolutionOutcome.NOT_REFUNDED);
    expect(state.submit).toHaveBeenCalled();
  });
});
