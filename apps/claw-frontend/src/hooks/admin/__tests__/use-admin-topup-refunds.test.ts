import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAdminTopupRefunds } from '@/hooks/admin/use-admin-topup-refunds';

const get = vi.fn();

vi.mock('@/services/shared/api-client', () => ({
  apiClient: { get: (...args: unknown[]) => get(...args) },
}));

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

function wrapper({ children }: { children: ReactNode }): ReactNode {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return createElement(QueryClientProvider, { client }, children);
}

describe('useAdminTopupRefunds', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    get.mockResolvedValue({
      data: { data: [{ id: 'charge-1' }], meta: { total: 41, page: 1, limit: 20, totalPages: 3 } },
    });
  });

  it('reads one page of bought-credit payments and asks again for the next', async () => {
    const { result } = renderHook(() => useAdminTopupRefunds(), { wrapper });

    await waitFor(() => expect(result.current.total).toBe(41));
    expect(result.current.totalPages).toBe(3);
    expect(result.current.transactions).toHaveLength(1);
    expect(get).toHaveBeenCalledWith('/admin/billing/refunds/topup-transactions', {
      page: '1',
      limit: '20',
    });

    act(() => result.current.setPage(2));

    await waitFor(() =>
      expect(get).toHaveBeenCalledWith('/admin/billing/refunds/topup-transactions', {
        page: '2',
        limit: '20',
      }),
    );
  });
});
