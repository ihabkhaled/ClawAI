import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WatchdogAcknowledgedFilter } from '@/enums/watchdog-acknowledged-filter.enum';
import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import { WatchdogExportFormat } from '@/enums/watchdog-export-format.enum';
import { WatchdogSeverity } from '@/enums/watchdog-severity.enum';
import { useWatchdogAlertsPage } from '@/hooks/admin/use-watchdog-alerts-page';

const mockSearch = vi.fn();
const mockDownload = vi.fn();
const mockReplace = vi.fn();
let currentSearch = '';
const mockAcknowledgeWatchdogAlert = vi.fn();
const mockShowToastSuccess = vi.fn();
const mockShowToastApiError = vi.fn();

vi.mock('@/repositories/admin/security-watchdog.repository', () => ({
  searchWatchdogAlerts: (...args: unknown[]) => mockSearch(...args),
  downloadWatchdogExport: (...args: unknown[]) => mockDownload(...args),
  acknowledgeWatchdogAlert: (...args: unknown[]) => mockAcknowledgeWatchdogAlert(...args),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => '/admin/security/watchdog/alerts',
  useSearchParams: () => new URLSearchParams(currentSearch),
}));
vi.mock('@/hooks/auth/use-permissions', () => ({ usePermissions: () => ({ can: () => true }) }));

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

function pageOf(items: unknown[]): Record<string, unknown> {
  return { items, total: items.length, page: 1, pageSize: 25, totalPages: 1, facets: {} };
}

function useAlerts(): ReturnType<typeof useWatchdogAlertsPage>['alerts'] {
  return useWatchdogAlertsPage().alerts;
}

describe('useWatchdogAlertsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentSearch = '';
  });

  it('returns alerts from the search', async () => {
    mockSearch.mockResolvedValue(pageOf([sampleAlert]));
    const { result } = renderHook(() => useAlerts(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
  });

  it('asks for open alerts by default and for the URL filters otherwise', async () => {
    mockSearch.mockResolvedValue(pageOf([]));
    renderHook(() => useAlerts(), { wrapper: makeWrapper() });
    await waitFor(() => expect(mockSearch).toHaveBeenCalled());
    expect(mockSearch.mock.calls[0]?.[0]).toMatchObject({
      acknowledged: 'false',
      sort: 'createdAt',
      order: 'desc',
      page: 1,
    });

    mockSearch.mockClear();
    currentSearch = 'al_ack=all&al_verdict=incident&al_status=stored&al_sort=lastSeenAt&al_page=3';
    renderHook(() => useAlerts(), { wrapper: makeWrapper() });
    await waitFor(() => expect(mockSearch).toHaveBeenCalled());
    expect(mockSearch.mock.calls[0]?.[0]).toMatchObject({
      acknowledged: 'all',
      verdict: ['incident'],
      status: ['stored'],
      sort: 'lastSeenAt',
      page: 3,
    });
  });

  it('writes the acknowledged choice to the URL and returns to page 1', () => {
    currentSearch = 'al_page=3';
    mockSearch.mockResolvedValue(pageOf([]));
    const { result } = renderHook(() => useAlerts(), { wrapper: makeWrapper() });
    act(() => result.current.controls.setAcknowledged(WatchdogAcknowledgedFilter.ALL));
    expect(mockReplace).toHaveBeenCalledWith('/admin/security/watchdog/alerts?al_ack=all', {
      scroll: false,
    });
  });

  it.each([
    ['noise=only', 'only'],
    ['', 'exclude'],
  ])('exports the same noise view as the list (%s)', async (search, noise) => {
    currentSearch = search;
    mockSearch.mockResolvedValue(pageOf([]));
    mockDownload.mockRejectedValue(new Error('not saved in this test'));
    const { result } = renderHook(() => useAlerts(), { wrapper: makeWrapper() });
    await waitFor(() => expect(mockSearch).toHaveBeenCalled());
    expect(mockSearch.mock.calls[0]?.[0]).toMatchObject({ noise });

    await act(async () => {
      result.current.exporter.download(WatchdogExportFormat.CSV);
    });

    expect(mockDownload.mock.calls[0]?.[2]).toMatchObject({ noise });
  });

  it('surfaces a query error', async () => {
    mockSearch.mockRejectedValue(new Error('list-failed'));
    const { result } = renderHook(() => useAlerts(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it('acknowledging succeeds: toasts, invalidates, clears acknowledgingId', async () => {
    mockSearch.mockResolvedValue(pageOf([sampleAlert]));
    mockAcknowledgeWatchdogAlert.mockResolvedValue({
      id: 'alert-1',
      acknowledgedAt: '2026-12-05T09:00:00.000Z',
    });
    const { result } = renderHook(() => useAlerts(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.rows).toHaveLength(1));

    act(() => {
      result.current.onAcknowledge('alert-1');
    });

    await waitFor(() => expect(mockShowToastSuccess).toHaveBeenCalled());
    expect(mockAcknowledgeWatchdogAlert).toHaveBeenCalledWith('alert-1');
    expect(result.current.acknowledgingId).toBeNull();
  });

  it('acknowledging failure: apiError toast, clears acknowledgingId, alert stays', async () => {
    mockSearch.mockResolvedValue(pageOf([sampleAlert]));
    mockAcknowledgeWatchdogAlert.mockRejectedValue(new Error('ack-failed'));
    const { result } = renderHook(() => useAlerts(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.rows).toHaveLength(1));

    act(() => {
      result.current.onAcknowledge('alert-1');
    });

    await waitFor(() => expect(mockShowToastApiError).toHaveBeenCalled());
    expect(result.current.acknowledgingId).toBeNull();
    expect(result.current.rows).toHaveLength(1);
  });

  it('tracks acknowledgingId while the mutation is in flight', async () => {
    mockSearch.mockResolvedValue(pageOf([sampleAlert]));
    let resolveAck: (() => void) | null = null;
    mockAcknowledgeWatchdogAlert.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveAck = () => resolve({ id: 'alert-1', acknowledgedAt: 'x' });
        }),
    );
    const { result } = renderHook(() => useAlerts(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.rows).toHaveLength(1));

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
