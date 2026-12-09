import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';
import { useAdminWatchdogHeartbeats } from '@/hooks/admin/use-admin-watchdog-heartbeats';

const mockListWatchdogHeartbeats = vi.fn();

vi.mock('@/repositories/admin/security-watchdog.repository', () => ({
  listWatchdogHeartbeats: (...args: unknown[]) => mockListWatchdogHeartbeats(...args),
}));

function makeWrapper(): (props: { children: ReactNode }) => ReactElement {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }): ReactElement {
    return React.createElement(QueryClientProvider, { client: queryClient }, children);
  };
}

describe('useAdminWatchdogHeartbeats', () => {
  beforeEach(() => vi.clearAllMocks());

  it('builds the fixed twelve-domain strip from whatever the server sends', async () => {
    mockListWatchdogHeartbeats.mockResolvedValue([
      {
        domain: WatchdogDomain.LOG,
        state: 'ACTIVE',
        reason: null,
        message: 'ok',
        lastHeartbeatAt: new Date().toISOString(),
        lastEventAt: null,
      },
    ]);
    const { result } = renderHook(() => useAdminWatchdogHeartbeats(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.rows).toHaveLength(12);
    const logRow = result.current.rows.find((row) => row.domain === WatchdogDomain.LOG);
    expect(logRow?.status).toBe(WatchdogHeartbeatStatus.ACTIVE);
  });

  it('still renders all twelve domains, as UNKNOWN, when the request fails', async () => {
    mockListWatchdogHeartbeats.mockRejectedValue(
      Object.assign(new Error('revoked'), { status: 401, code: 'SESSION_REVOKED' }),
    );
    const { result } = renderHook(() => useAdminWatchdogHeartbeats(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toEqual({
      messageKey: 'adminWatchdog.errors.sessionRevoked',
      detail: '401 SESSION_REVOKED',
    });
    expect(result.current.rows).toHaveLength(12);
    expect(result.current.rows.every((row) => row.status === WatchdogHeartbeatStatus.UNKNOWN)).toBe(
      true,
    );
  });
});
