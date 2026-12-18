import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useDeepResearchBuy } from '@/hooks/research/use-deep-research-buy';

const eligibilityMock = vi.hoisted(() => vi.fn());
vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: { eligibility: eligibilityMock },
}));

const terms = {
  minMicroUsd: 1_000_000,
  maxMicroUsd: 20_000_000,
  defaultMicroUsd: 2_000_000,
  marginBps: 1060,
};
const answer = (over: Record<string, unknown> = {}, available = true) => ({
  available,
  allowance: {
    limit: 5,
    used: 5,
    remaining: 0,
    priceMicroUsd: 1_000_000,
    creditAvailableMicroUsd: 6_000_000,
    exempt: false,
    budget: terms,
    ...over,
  },
});

const run = () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  );
  return renderHook(() => useDeepResearchBuy(), { wrapper });
};

describe('useDeepResearchBuy', () => {
  beforeEach(() => eligibilityMock.mockReset());

  it('offers the server range cut at the credit, starting at the server default', async () => {
    eligibilityMock.mockResolvedValue(answer());
    const { result } = run();
    await waitFor(() => expect(result.current.offered).toBe(true));
    expect(result.current.choice?.maxMicroUsd).toBe(6_000_000);
    expect(result.current.value).toBe(2_000_000);
  });

  it('reports no credit when the wallet is empty', async () => {
    eligibilityMock.mockResolvedValue(answer({ creditAvailableMicroUsd: 0 }));
    const { result } = run();
    await waitFor(() => expect(result.current.hasNoCredit).toBe(true));
    expect(result.current.choice).toBeNull();
  });

  it.each([
    ['an administrator', answer({ exempt: true })],
    ['an older server with no terms', answer({ budget: undefined })],
    ['Deep research not available', answer({}, false)],
  ])('hides the card for %s', async (_name, data) => {
    eligibilityMock.mockResolvedValue(data);
    const { result } = run();
    await waitFor(() => expect(eligibilityMock).toHaveBeenCalled());
    expect(result.current.offered).toBe(false);
  });
});
