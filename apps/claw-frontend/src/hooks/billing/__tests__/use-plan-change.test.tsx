import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { usePlanChange } from '@/hooks/billing/use-plan-change';

const quotePlanChange = vi.fn();
vi.mock('@/repositories/billing/billing.repository', () => ({
  billingRepository: {
    quotePlanChange: (...args: unknown[]) => quotePlanChange(...args),
    confirmPlanChange: vi.fn(),
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/utilities/toast.utility', () => ({
  showToast: { error: vi.fn(), success: vi.fn() },
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);
const ask = (targetPlanId: string) => ({ targetPlanId, billingInterval: 'MONTHLY' });

describe('usePlanChange', () => {
  beforeEach(() => vi.clearAllMocks());

  it('drops the quote of another plan when a new quote is asked for and fails', async () => {
    quotePlanChange.mockResolvedValueOnce({ quoteId: 'plan-a' });
    const { result } = renderHook(() => usePlanChange(), { wrapper });
    act(() => result.current.requestQuote(ask('a')));
    await waitFor(() => expect(result.current.quote?.quoteId).toBe('plan-a'));

    quotePlanChange.mockRejectedValueOnce(new Error('down'));
    act(() => result.current.requestQuote(ask('b')));
    await waitFor(() => expect(result.current.error).not.toBeNull());

    expect(result.current.quote).toBeNull();
  });

  it('ignores a slow answer for a plan the user left', async () => {
    let answerA: (quote: { quoteId: string }) => void = () => undefined;
    quotePlanChange.mockReturnValueOnce(
      new Promise((resolve) => {
        answerA = resolve;
      }),
    );
    quotePlanChange.mockResolvedValueOnce({ quoteId: 'plan-b' });
    const { result } = renderHook(() => usePlanChange(), { wrapper });
    act(() => result.current.requestQuote(ask('a')));
    act(() => result.current.requestQuote(ask('b')));
    await waitFor(() => expect(result.current.quote?.quoteId).toBe('plan-b'));

    await act(async () => {
      answerA({ quoteId: 'plan-a' });
      await Promise.resolve();
    });

    expect(result.current.quote?.quoteId).toBe('plan-b');
  });
});
