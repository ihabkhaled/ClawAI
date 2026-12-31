import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useCreditTopup } from '@/hooks/credit/use-credit-topup';
import { queryKeys } from '@/repositories/shared/query-keys';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/repositories/credit/credit.repository', () => ({ creditRepository: {} }));
vi.mock('@/utilities/toast.utility', () => ({
  showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

describe('useCreditTopup', () => {
  it('asks again for the wallet, the entitlements and the models the picker may show', async () => {
    const queryClient = new QueryClient();
    const keys = [
      queryKeys.credit.wallet(),
      queryKeys.myEntitlements.all,
      queryKeys.chat.modelAccess('catalogue'),
    ];
    for (const key of keys) {
      queryClient.setQueryData(key, {});
    }
    const wrapper = ({ children }: { children: ReactNode }): React.ReactElement => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useCreditTopup(), { wrapper });

    await act(async () => {
      await result.current.completeGateway();
    });

    for (const key of keys) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }
  });
});
