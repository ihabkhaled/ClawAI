import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useDeepResearchForm } from '@/hooks/research/use-deep-research-form';
import type { DeepResearchJobsAllowance } from '@/types/deep-research-jobs.types';

const startMock = vi.hoisted(() => vi.fn());
vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: { start: startMock },
}));

const spent: DeepResearchJobsAllowance = {
  limit: 5,
  used: 5,
  remaining: 0,
  priceMicroUsd: 1_000_000,
  creditAvailableMicroUsd: 8_000_000,
  exempt: false,
  maxCostMicroUsdPerJob: 1_000_000,
  budget: {
    minMicroUsd: 1_000_000,
    maxMicroUsd: 20_000_000,
    defaultMicroUsd: 2_000_000,
    marginBps: 1060,
  },
};

const setup = (allowance: DeepResearchJobsAllowance | null, buyRequested = false) => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  );
  const hook = renderHook(() => useDeepResearchForm(10, allowance, buyRequested), {
    wrapper,
  });
  act(() => hook.result.current.change({ topic: 'A topic worth studying' }));
  return hook;
};

describe('the Deep research start form with a budget', () => {
  beforeEach(() => {
    startMock.mockReset();
    startMock.mockResolvedValue({});
  });

  it('opens the budget box instead of starting when the monthly jobs are used', () => {
    const { result } = setup(spent);
    act(() => result.current.submit());
    expect(result.current.consentOpen).toBe(true);
    expect(startMock).not.toHaveBeenCalled();
  });

  it('opens the budget box for a budget picked on the billing card even when included jobs are left', () => {
    const { result } = setup({ ...spent, used: 1, remaining: 4 }, true);
    act(() => result.current.submit());
    expect(result.current.consentOpen).toBe(true);
    expect(startMock).not.toHaveBeenCalled();
  });

  it('starts an included job without the box when no budget was asked for and jobs are left', async () => {
    const { result } = setup({ ...spent, used: 1, remaining: 4 });
    act(() => result.current.submit());
    await waitFor(() => expect(startMock).toHaveBeenCalledTimes(1));
    expect(result.current.consentOpen).toBe(false);
  });

  it('sends the picked budget as both the budget and the price agreed to', async () => {
    const { result } = setup(spent);
    act(() => result.current.confirmPaid(4_000_000));
    await waitFor(() => expect(startMock).toHaveBeenCalledTimes(1));
    expect(startMock.mock.calls[0]?.[0]).toMatchObject({
      confirmedPaid: true,
      confirmedPriceMicroUsd: 4_000_000,
      budgetMicroUsd: 4_000_000,
    });
  });

  it('keeps the flat price when no budget was picked (an older server)', async () => {
    const { result } = setup({ ...spent, budget: null });
    act(() => result.current.confirmPaid());
    await waitFor(() => expect(startMock).toHaveBeenCalledTimes(1));
    const body = startMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(body['confirmedPriceMicroUsd']).toBe(1_000_000);
    expect(body).not.toHaveProperty('budgetMicroUsd');
  });

  it('starts without the box when credit is below the smallest budget, so the refusal answers', async () => {
    const { result } = setup({ ...spent, creditAvailableMicroUsd: 0 });
    act(() => result.current.submit());
    await waitFor(() => expect(startMock).toHaveBeenCalledTimes(1));
    expect(result.current.consentOpen).toBe(false);
    expect(startMock.mock.calls[0]?.[0]).not.toHaveProperty('confirmedPaid');
  });
});
