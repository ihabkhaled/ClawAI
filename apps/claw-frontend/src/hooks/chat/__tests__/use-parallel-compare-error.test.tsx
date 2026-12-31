import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren, ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useParallelCompare } from '@/hooks/chat/use-parallel-compare';

const sendParallel = vi.fn();
const apiError = vi.fn();
const reportRefusal = vi.fn();
const t = (key: string): string => key;

vi.mock('@/repositories/chat/chat.repository', () => ({
  chatRepository: { sendParallel: (data: unknown) => sendParallel(data) },
}));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t }) }));
vi.mock('@/hooks/research/use-deep-research-handover', () => ({
  useDeepResearchHandover: () => ({ handOver: () => false, reportRefusal }),
}));
vi.mock('@/utilities', () => ({
  detectPlanFeatureGate: () => null,
  logger: { info: vi.fn(), error: vi.fn() },
  showToast: { apiError: (...args: unknown[]) => apiError(...args) },
}));

const wrapper = ({ children }: PropsWithChildren): ReactElement => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('useParallelCompare refusals', () => {
  it('hands a used-up limit to the page card, not to a toast', async () => {
    const refusal = Object.assign(new Error('Monthly usage limit of your plan reached'), {
      code: 'PROVIDER_COST_BUDGET_EXCEEDED',
    });
    sendParallel.mockRejectedValue(refusal);
    const { result } = renderHook(() => useParallelCompare(), { wrapper });

    act(() => result.current.send({ content: 'hi', models: [] }));

    await waitFor(() => expect(reportRefusal).toHaveBeenCalled());
    expect(apiError).not.toHaveBeenCalled();
  });

  it('translates any other refusal, so it is not shown as the server English', async () => {
    const refusal = Object.assign(new Error('Provider is down'), { code: 'SOMETHING_ELSE' });
    sendParallel.mockRejectedValue(refusal);
    const { result } = renderHook(() => useParallelCompare(), { wrapper });

    act(() => result.current.send({ content: 'hi', models: [] }));

    await waitFor(() => expect(apiError).toHaveBeenCalled());
    expect(apiError).toHaveBeenCalledWith(refusal, 'compare.compareFailed', { translate: t });
  });
});
