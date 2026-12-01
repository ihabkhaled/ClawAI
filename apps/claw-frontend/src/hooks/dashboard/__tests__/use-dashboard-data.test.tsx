import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Permission, UserRole } from '@/enums';
import { useDashboardData } from '@/hooks/dashboard/use-dashboard-data';
import { chatRepository } from '@/repositories/chat/chat.repository';
import { connectorRepository } from '@/repositories/connectors/connector.repository';
import { useAuthStore } from '@/stores/auth.store';
import type { UserProfile } from '@/types';

vi.mock('@/repositories/chat/chat.repository', () => ({
  chatRepository: { getThreads: vi.fn() },
}));
vi.mock('@/repositories/connectors/connector.repository', () => ({
  connectorRepository: { getConnectors: vi.fn().mockResolvedValue({ data: [] }) },
}));
vi.mock('@/repositories/ollama/ollama.repository', () => ({
  ollamaRepository: { getLocalModels: vi.fn().mockResolvedValue({ data: [] }) },
}));
vi.mock('@/repositories/health/health.repository', () => ({
  healthRepository: { getAggregatedHealth: vi.fn().mockResolvedValue(null) },
}));

const getThreads = vi.mocked(chatRepository.getThreads);

function wrapper({ children }: { children: ReactNode }): ReactElement {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('useDashboardData thread count', () => {
  beforeEach(() => {
    getThreads.mockReset();
    getThreads.mockImplementation(async (params) => ({
      data: [],
      meta: {
        total: params?.['origin'] === 'CODING_AGENT' ? 4 : 7,
        page: 1,
        limit: 1,
        totalPages: 1,
      },
    }));
  });

  // The list defaults to web threads; the coding agent's runs are the same user's work.
  it('counts web chats and coding-agent threads together', async () => {
    const { result } = renderHook(() => useDashboardData(), { wrapper });

    await waitFor(() => expect(result.current.statCards[0]?.value).toBe(11));
    expect(getThreads).toHaveBeenCalledWith({ limit: '1', page: '1' });
    expect(getThreads).toHaveBeenCalledWith({ limit: '1', page: '1', origin: 'CODING_AGENT' });
  });
});

// GET /connectors is ADMIN_CONNECTORS_MANAGE on the server: asking without it is a 403 in the console.
describe('useDashboardData connector card permission', () => {
  const getConnectors = vi.mocked(connectorRepository.getConnectors);

  function signIn(role: UserRole, permissions: Permission[]): void {
    useAuthStore.setState({ user: { id: 'u1', role, permissions } as UserProfile });
  }

  beforeEach(() => {
    getThreads.mockReset();
    getThreads.mockResolvedValue({
      data: [],
      meta: { total: 0, page: 1, limit: 1, totalPages: 0 },
    });
    getConnectors.mockClear();
  });

  it('does not ask for connectors, and draws no connector card, for an ordinary user', async () => {
    signIn(UserRole.USER, [Permission.VIEW_DASHBOARD]);

    const { result } = renderHook(() => useDashboardData(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(getConnectors).not.toHaveBeenCalled();
    expect(result.current.isError).toBe(false);
    expect(result.current.statCards.map((card) => card.label)).toEqual([
      'dashboard.totalThreads',
      'dashboard.localModels',
      'dashboard.systemHealth',
    ]);
  });

  it('asks and draws the card for a user who holds the permission', async () => {
    signIn(UserRole.USER, [Permission.ADMIN_CONNECTORS_MANAGE]);

    const { result } = renderHook(() => useDashboardData(), { wrapper });

    await waitFor(() => expect(result.current.statCards[1]?.value).toBe(0));
    expect(getConnectors).toHaveBeenCalledWith({ limit: '100' });
    expect(result.current.statCards[1]?.label).toBe('dashboard.activeConnectors');
    expect(result.current.statCards).toHaveLength(4);
  });
});
