import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useDeepResearchWithdraw } from '@/hooks/research/use-deep-research-withdraw';

const withdrawMock = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: { withdrawConsent: withdrawMock },
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ locale: 'en', t: (key: string) => key }),
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('withdrawing consent', () => {
  it('asks first, then withdraws that job and closes', async () => {
    const { result } = renderHook(() => useDeepResearchWithdraw('job-1'), { wrapper });
    act(() => result.current.setOpen(true));
    expect(withdrawMock).not.toHaveBeenCalled();

    act(() => result.current.withdraw());

    await waitFor(() => expect(result.current.open).toBe(false));
    expect(withdrawMock).toHaveBeenCalledWith('job-1');
  });
});
