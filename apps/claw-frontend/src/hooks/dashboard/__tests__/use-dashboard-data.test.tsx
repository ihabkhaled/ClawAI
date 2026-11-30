import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useDashboardData } from '@/hooks/dashboard/use-dashboard-data';
import { chatRepository } from '@/repositories/chat/chat.repository';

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
