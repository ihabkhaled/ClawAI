import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import { WatchdogSeverity } from '@/enums/watchdog-severity.enum';
import { useAdminWatchdogAlerts } from '@/hooks/admin/use-admin-watchdog-alerts';

const mockListWatchdogAlerts = vi.fn();
const mockAcknowledgeWatchdogAlert = vi.fn();
const mockShowToastSuccess = vi.fn();
const mockShowToastApiError = vi.fn();

vi.mock('@/repositories/admin/security-watchdog.repository', () => ({
  listWatchdogAlerts: (...args: unknown[]) => mockListWatchdogAlerts(...args),
  acknowledgeWatchdogAlert: (...args: unknown[]) => mockAcknowledgeWatchdogAlert(...args),
}));

vi.mock('@/utilities', async (importOriginal) => {
  const mod = await importOriginal<Record<string, unknown>>();
  return {
    ...mod,
    showToast: {
      success: (...args: unknown[]) => mockShowToastSuccess(...args),
      apiError: (...args: unknown[]) => mockShowToastApiError(...args),
      error: vi.fn(),
      info: vi.fn(),
      warning: vi.fn(),
    },
  };
});

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en', dir: 'ltr' }),
}));

function makeWrapper(): (props: { children: ReactNode }) => ReactElement {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }): ReactElement {
    return React.createElement(QueryClientProvider, { client: queryClient }, children);
  };
}

const sampleAlert = {
  id: 'alert-1',
  domain: WatchdogDomain.CERT,
  severity: WatchdogSeverity.HIGH,
  explanation: 'The certificate for claw.local expires in 3 days.',
  createdAt: '2026-12-05T08:00:00.000Z',
};

describe('useAdminWatchdogAlerts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns alerts from the query', async () => {
    mockListWatchdogAlerts.mockResolvedValue([sampleAlert]);
    const { result } = renderHook(() => useAdminWatchdogAlerts(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.alerts).toHaveLength(1));
  });

  it('surfaces a query error', async () => {
    mockListWatchdogAlerts.mockRejectedValue(new Error('list-failed'));
    const { result } = renderHook(() => useAdminWatchdogAlerts(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it('acknowledging succeeds: toasts, invalidates, clears acknowledgingId', async () => {
    mockListWatchdogAlerts.mockResolvedValue([sampleAlert]);
    mockAcknowledgeWatchdogAlert.mockResolvedValue({
      id: 'alert-1',
      acknowledgedAt: '2026-12-05T09:00:00.000Z',
    });
    const { result } = renderHook(() => useAdminWatchdogAlerts(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.alerts).toHaveLength(1));

    act(() => {
      result.current.onAcknowledge('alert-1');
    });

    await waitFor(() => expect(mockShowToastSuccess).toHaveBeenCalled());
    expect(mockAcknowledgeWatchdogAlert).toHaveBeenCalledWith('alert-1');
    expect(result.current.acknowledgingId).toBeNull();
  });

  it('acknowledging failure: apiError toast, clears acknowledgingId, alert stays', async () => {
    mockListWatchdogAlerts.mockResolvedValue([sampleAlert]);
    mockAcknowledgeWatchdogAlert.mockRejectedValue(new Error('ack-failed'));
    const { result } = renderHook(() => useAdminWatchdogAlerts(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.alerts).toHaveLength(1));

    act(() => {
      result.current.onAcknowledge('alert-1');
    });

    await waitFor(() => expect(mockShowToastApiError).toHaveBeenCalled());
    expect(result.current.acknowledgingId).toBeNull();
    expect(result.current.alerts).toHaveLength(1);
  });

  it('tracks acknowledgingId while the mutation is in flight', async () => {
    mockListWatchdogAlerts.mockResolvedValue([sampleAlert]);
    let resolveAck: (() => void) | null = null;
    mockAcknowledgeWatchdogAlert.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveAck = () => resolve({ id: 'alert-1', acknowledgedAt: 'x' });
        }),
    );
    const { result } = renderHook(() => useAdminWatchdogAlerts(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.alerts).toHaveLength(1));

    act(() => {
      result.current.onAcknowledge('alert-1');
    });
    await waitFor(() => expect(result.current.acknowledgingId).toBe('alert-1'));

    act(() => {
      resolveAck?.();
    });
    await waitFor(() => expect(result.current.acknowledgingId).toBeNull());
  });
});
