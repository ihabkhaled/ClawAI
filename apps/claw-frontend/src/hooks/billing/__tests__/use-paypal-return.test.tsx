import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BillingReturnPhase } from '@/enums/billing.enum';
import { usePaypalReturn } from '@/hooks/billing/use-paypal-return';

const mockComplete = vi.fn();
const mockCompletePaymob = vi.fn();
const mockReplace = vi.fn();
const searchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
  useSearchParams: () => searchParams,
}));

vi.mock('@/repositories/billing/billing.repository', () => ({
  billingRepository: {
    completePaypalCheckout: (...args: unknown[]) => mockComplete(...args),
    completePaymobCheckout: (...args: unknown[]) => mockCompletePaymob(...args),
  },
}));

describe('usePaypalReturn', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    searchParams.delete('session');
    searchParams.delete('state');
    searchParams.delete('token');
    searchParams.delete('gateway');
  });

  it('completes a Paymob return from the server-owned checkout session', async () => {
    searchParams.set('session', 'checkout-1');
    searchParams.set('gateway', 'PAYMOB');
    mockCompletePaymob.mockResolvedValue({ status: 'COMPLETED' });
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined);

    const { result } = renderHook(() => usePaypalReturn());

    await waitFor(() => {
      expect(result.current.phase).toBe(BillingReturnPhase.SUCCESS);
    });
    expect(mockCompletePaymob).toHaveBeenCalledWith('checkout-1');
    expect(mockComplete).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  // The server answers 200 while another tab or the webhook still holds the capture.
  it('does not claim success for a session that is not completed yet', async () => {
    searchParams.set('session', 'checkout-1');
    searchParams.set('state', 'a'.repeat(64));
    searchParams.set('token', '5O190127TN364715T');
    mockComplete.mockResolvedValue({ id: 'checkout-1', status: 'VERIFIED' });
    vi.spyOn(window, 'close').mockImplementation(() => undefined);

    const { result } = renderHook(() => usePaypalReturn());

    await waitFor(() => {
      expect(result.current.phase).toBe(BillingReturnPhase.PENDING);
    });
  });

  it('completes the bound checkout once and closes the payment window', async () => {
    searchParams.set('session', 'checkout-1');
    searchParams.set('state', 'a'.repeat(64));
    searchParams.set('token', '5O190127TN364715T');
    mockComplete.mockResolvedValue({ id: 'checkout-1', status: 'COMPLETED' });
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined);

    const { result, rerender } = renderHook(() => usePaypalReturn());
    rerender();

    await waitFor(() => {
      expect(result.current.phase).toBe(BillingReturnPhase.SUCCESS);
    });
    expect(mockComplete).toHaveBeenCalledOnce();
    expect(mockComplete).toHaveBeenCalledWith('checkout-1', {
      providerOrderId: '5O190127TN364715T',
      state: 'a'.repeat(64),
    });
    expect(close).toHaveBeenCalledOnce();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('rejects a malformed return locally without calling the API', async () => {
    searchParams.set('session', 'checkout-1');
    searchParams.set('state', 'short');

    const { result } = renderHook(() => usePaypalReturn());

    await waitFor(() => {
      expect(result.current.phase).toBe(BillingReturnPhase.ERROR);
    });
    expect(mockComplete).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
