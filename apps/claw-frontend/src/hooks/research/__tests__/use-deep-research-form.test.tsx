import { DeepResearchPriceLineKey } from '@claw/shared-types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useDeepResearchForm } from '@/hooks/research/use-deep-research-form';
import type { DeepResearchJobsAllowance } from '@/types/deep-research-jobs.types';

const startMock = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
const quoteMock = vi.hoisted(() => vi.fn());
vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: { start: startMock, quote: quoteMock },
}));

const spent: DeepResearchJobsAllowance = {
  limit: 5,
  used: 5,
  remaining: 0,
  priceMicroUsd: 1_000_000,
  creditAvailableMicroUsd: 8_000_000,
  exempt: false,
  budget: {
    minMicroUsd: 1_000_000,
    maxMicroUsd: 20_000_000,
    defaultMicroUsd: 2_000_000,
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
    quoteMock.mockReset();
    quoteMock.mockResolvedValue({ quote: null, reason: null });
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

const line = (key: DeepResearchPriceLineKey, priceMicroUsd: number) => ({
  key,
  priceMicroUsd,
  plannedUnits: 2,
});
const video = line(DeepResearchPriceLineKey.AUDIOVISUAL_VIDEO, 1_500_000);
const review = line(DeepResearchPriceLineKey.SECOND_REVIEW, 9_000_000);
const answer = {
  quote: {
    options: [video, review],
    limit: { minMicroUsd: 1_000_000, maxMicroUsd: 8_000_000, suggestedMicroUsd: 2_000_000 },
    creditAvailableMicroUsd: 8_000_000,
  },
  reason: null,
};

describe('the Deep research start form with extras', () => {
  beforeEach(() => {
    startMock.mockReset();
    startMock.mockResolvedValue({});
    quoteMock.mockReset();
    quoteMock.mockResolvedValue(answer);
  });

  const open = async () => {
    const hook = setup(spent);
    act(() => hook.result.current.submit());
    await waitFor(() => expect(hook.result.current.options).not.toBeNull());
    return hook;
  };

  it('offers nothing and still starts when the quote cannot be read', async () => {
    quoteMock.mockRejectedValue(new Error('missing'));
    const { result } = setup(spent);
    act(() => result.current.submit());
    await waitFor(() => expect(quoteMock).toHaveBeenCalled());
    expect(result.current.options).toBeNull();
    act(() => result.current.confirmPaid(2_000_000));
    await waitFor(() => expect(startMock).toHaveBeenCalledTimes(1));
    expect(startMock.mock.calls[0]?.[0]).not.toHaveProperty('options');
  });

  it('raises the smallest budget by a chosen option, disables what does not fit and sends the choice', async () => {
    const { result } = await open();
    expect(result.current.options?.minMicroUsd).toBe(1_000_000);
    expect(result.current.options?.rows.map((row) => row.disabled)).toEqual([false, true]);
    act(() => result.current.options?.toggle(video.key));
    expect(result.current.options?.minMicroUsd).toBe(2_500_000);
    act(() => result.current.confirmPaid(3_000_000));
    await waitFor(() => expect(startMock).toHaveBeenCalledTimes(1));
    expect(startMock.mock.calls[0]?.[0]).toMatchObject({
      budgetMicroUsd: 3_000_000,
      options: [video],
    });
  });

  it('asks for the quote again when the start is refused', async () => {
    startMock.mockRejectedValue(new Error('refused'));
    const { result } = await open();
    act(() => result.current.confirmPaid(2_000_000));
    await waitFor(() => expect(quoteMock).toHaveBeenCalledTimes(2));
  });
});
