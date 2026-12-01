import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Permission, UserRole } from '@/enums';
import { useConnectors } from '@/hooks/connectors/use-connectors';
import { connectorRepository } from '@/repositories/connectors/connector.repository';
import { useAuthStore } from '@/stores/auth.store';
import type { UserProfile } from '@/types';

vi.mock('@/repositories/connectors/connector.repository', () => ({
  connectorRepository: { getConnectors: vi.fn() },
}));

const getConnectors = vi.mocked(connectorRepository.getConnectors);

function wrapper({ children }: { children: ReactNode }): ReactElement {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function signIn(role: UserRole, permissions: Permission[]): void {
  useAuthStore.setState({ user: { id: 'u1', role, permissions } as UserProfile });
}

describe('useConnectors permission gate', () => {
  beforeEach(() => {
    getConnectors.mockReset();
    getConnectors.mockResolvedValue({
      data: [],
      meta: { total: 0, page: 1, limit: 20, totalPages: 0 },
    });
  });

  // GET /connectors is ADMIN_CONNECTORS_MANAGE on the server: asking without it is a 403.
  it('never asks for a user without ADMIN_CONNECTORS_MANAGE', async () => {
    signIn(UserRole.USER, [Permission.MODELS_CATALOG_VIEW]);

    const { result } = renderHook(() => useConnectors(), { wrapper });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(getConnectors).not.toHaveBeenCalled();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isError).toBe(false);
    expect(result.current.connectors).toEqual([]);
  });

  it('asks for a role that was granted the permission', async () => {
    signIn(UserRole.OPERATOR, [Permission.ADMIN_CONNECTORS_MANAGE]);

    renderHook(() => useConnectors(), { wrapper });

    await waitFor(() => expect(getConnectors).toHaveBeenCalledTimes(1));
  });

  it('asks for an administrator, who holds every permission', async () => {
    signIn(UserRole.ADMIN, []);

    renderHook(() => useConnectors(), { wrapper });

    await waitFor(() => expect(getConnectors).toHaveBeenCalledTimes(1));
  });
});
