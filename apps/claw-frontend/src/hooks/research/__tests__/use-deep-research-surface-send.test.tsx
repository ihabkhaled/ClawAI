import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ResearchMode } from '@/enums/research-mode.enum';
import { useDeepResearchSurfaceSend } from '@/hooks/research/use-deep-research-surface-send';
import { queryKeys } from '@/repositories/shared/query-keys';

vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: { preflight: vi.fn(), surfacePreflight: vi.fn() },
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ locale: 'en', t: (key: string) => key }),
}));

const wrapper = ({ children }: { children: ReactNode }) => {
  const client = new QueryClient();
  // Plenty left: the guard lets the send through at once.
  client.setQueryData(queryKeys.deepResearch.eligibility(), {
    available: true,
    reason: null,
    allowance: {
      size: 'STANDARD',
      limit: 5,
      used: 0,
      remaining: 5,
      priceMicroUsd: 1_000_000,
      creditAvailableMicroUsd: 0,
      exempt: false,
      blockedBy: null,
    },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

describe('a surface send of Deep research', () => {
  it('carries the trimmed focus and one request id', async () => {
    const run = vi.fn();
    const { result } = renderHook(
      () =>
        useDeepResearchSurfaceSend({
          selectedModel: null,
          research: { mode: ResearchMode.DEEP, focus: '  prices after 2023  ' },
        }),
      { wrapper },
    );
    await act(async () => {
      result.current.guardedSend(run, { topic: 'How do heat pumps age?' });
      await Promise.resolve();
    });
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ focus: 'prices after 2023', clientRequestId: expect.any(String) }),
    );
  });

  it('sends no focus on any other mode', () => {
    const run = vi.fn();
    const { result } = renderHook(
      () =>
        useDeepResearchSurfaceSend({
          selectedModel: null,
          research: { mode: ResearchMode.AUTO, focus: 'left over' },
        }),
      { wrapper },
    );
    result.current.guardedSend(run, { topic: 'How do heat pumps age?' });
    expect(run).toHaveBeenCalledWith({});
  });
});
