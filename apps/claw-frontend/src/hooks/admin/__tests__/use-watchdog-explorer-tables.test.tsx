import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import { WatchdogInsightsWindow } from '@/enums/watchdog-insights-window.enum';
import { useWatchdogEventsTable } from '@/hooks/admin/use-watchdog-events-table';
import { useWatchdogInsights } from '@/hooks/admin/use-watchdog-insights';
import { useWatchdogUrlParams } from '@/hooks/admin/use-watchdog-url-params';

const mockListEvents = vi.fn();
const mockInsights = vi.fn();
const mockReplace = vi.fn();
const mockPush = vi.fn();
let currentSearch = '';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
  usePathname: () => '/admin/security/watchdog',
  useSearchParams: () => new URLSearchParams(currentSearch),
}));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/repositories/admin/security-watchdog.repository', () => ({
  listWatchdogEvents: (...args: unknown[]) => mockListEvents(...args),
  getWatchdogInsights: (...args: unknown[]) => mockInsights(...args),
}));

function wrapper(): (props: { children: ReactNode }) => ReactElement {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }): ReactElement {
    return React.createElement(QueryClientProvider, { client }, children);
  };
}

const emptyPage = { items: [], total: 0, page: 1, pageSize: 25, totalPages: 1, facets: {} };

function useEvents(): ReturnType<typeof useWatchdogEventsTable> {
  return useWatchdogEventsTable(useWatchdogUrlParams());
}

function lastUrl(): URLSearchParams {
  const call = mockReplace.mock.calls.at(-1)?.[0] as string;
  return new URLSearchParams(call.split('?')[1] ?? '');
}

describe('useWatchdogEventsTable', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentSearch = '';
    mockListEvents.mockResolvedValue(emptyPage);
  });

  it('asks the service for the URL view: filters, range, sort and page', async () => {
    currentSearch =
      'ev_q=ssh&ev_sev=high,critical&ev_src=1.2.3.4&ev_from=2026-12-01&ev_sort=severity&ev_order=asc&ev_page=2&ev_size=50';
    renderHook(() => useEvents(), { wrapper: wrapper() });
    await waitFor(() => expect(mockListEvents).toHaveBeenCalled());
    expect(mockListEvents).toHaveBeenCalledWith(
      expect.objectContaining({
        q: 'ssh',
        severity: ['high', 'critical'],
        source: ['1.2.3.4'],
        from: '2026-12-01T00:00:00.000Z',
        sort: 'severity',
        order: 'asc',
        page: 2,
        pageSize: 50,
      }),
    );
  });

  it('writes a filter to the URL and returns to page 1', async () => {
    currentSearch = 'ev_page=4';
    const { result } = renderHook(() => useEvents(), { wrapper: wrapper() });
    act(() => result.current.controls.toggleFilter(WatchdogFilterField.SEVERITY, 'high'));
    expect(lastUrl().get('ev_sev')).toBe('high');
    expect(lastUrl().has('ev_page')).toBe(false);
    expect(mockReplace).toHaveBeenCalledWith(expect.stringContaining('/admin/security/watchdog?'), {
      scroll: false,
    });
  });

  it('commits the search 300 ms after the last key, not on each key', async () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useEvents(), { wrapper: wrapper() });
      act(() => result.current.controls.onSearchText('s'));
      act(() => result.current.controls.onSearchText('ssh'));
      act(() => {
        vi.advanceTimersByTime(299);
      });
      expect(mockReplace).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(2);
      });
      expect(mockReplace).toHaveBeenCalledTimes(1);
      expect(lastUrl().get('ev_q')).toBe('ssh');
    } finally {
      vi.useRealTimers();
    }
  });

  it('pages, changes page size and sorts (second click on a column flips the order)', () => {
    currentSearch = 'ev_page=2';
    const { result } = renderHook(() => useEvents(), { wrapper: wrapper() });
    act(() => result.current.controls.setPage(3));
    expect(lastUrl().get('ev_page')).toBe('3');
    act(() => result.current.controls.setPageSize(100));
    expect(lastUrl().get('ev_size')).toBe('100');
    expect(lastUrl().has('ev_page')).toBe(false);
    act(() => result.current.controls.setSort(result.current.state.sort));
    expect(lastUrl().get('ev_order')).toBe('asc');
  });

  it('clears every filter but keeps the page size', () => {
    currentSearch = 'ev_q=a&ev_sev=low&ev_size=50&ev_from=2026-12-01';
    const { result } = renderHook(() => useEvents(), { wrapper: wrapper() });
    expect(result.current.controls.hasActiveFilters).toBe(true);
    act(() => result.current.controls.clear());
    const url = lastUrl();
    expect(url.has('ev_q')).toBe(false);
    expect(url.has('ev_sev')).toBe(false);
    expect(url.has('ev_from')).toBe(false);
    expect(url.get('ev_size')).toBe('50');
  });

  it('keeps the previous rows while the next page loads', async () => {
    mockListEvents.mockResolvedValueOnce({ ...emptyPage, items: [{ id: 'a' }], total: 1 });
    const { result, rerender } = renderHook(() => useEvents(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    let release: (value: unknown) => void = () => undefined;
    mockListEvents.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
    currentSearch = 'ev_page=2';
    rerender();
    await waitFor(() => expect(result.current.isFetching).toBe(true));
    expect(result.current.rows).toHaveLength(1);
    expect(result.current.isLoading).toBe(false);
    release({ ...emptyPage, items: [{ id: 'b' }], total: 2 });
    await waitFor(() => expect(result.current.rows[0]?.id).toBe('b'));
  });

  it('exposes a load failure with a retry', async () => {
    mockListEvents.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useEvents(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isError).toBe(true));
    mockListEvents.mockResolvedValue(emptyPage);
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.isError).toBe(false));
  });

  it('toggles one expanded row at a time', () => {
    const { result } = renderHook(() => useEvents(), { wrapper: wrapper() });
    act(() => result.current.toggleExpanded('a'));
    expect(result.current.expandedId).toBe('a');
    act(() => result.current.toggleExpanded('b'));
    expect(result.current.expandedId).toBe('b');
    act(() => result.current.toggleExpanded('b'));
    expect(result.current.expandedId).toBeNull();
  });
});

describe('useWatchdogInsights', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentSearch = '';
    mockInsights.mockResolvedValue({ window: '24h', totals: { events: 0, bySeverity: {} } });
  });

  it('reads the window from the URL and writes a change back', async () => {
    currentSearch = 'win=7d';
    const { result } = renderHook(() => useWatchdogInsights(useWatchdogUrlParams()), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(mockInsights).toHaveBeenCalledWith(WatchdogInsightsWindow.DAYS_7));
    act(() => result.current.setWindow(WatchdogInsightsWindow.DAYS_30));
    expect(lastUrl().get('win')).toBe('30d');
  });

  it('opens the events route filtered to a top value, from the start of the window', () => {
    currentSearch = 'win=7d';
    const { result } = renderHook(() => useWatchdogInsights(useWatchdogUrlParams()), {
      wrapper: wrapper(),
    });
    act(() => result.current.applyFilter(WatchdogFilterField.SOURCE, '9.9.9.9'));
    const target = mockPush.mock.calls.at(-1)?.[0] as string;
    expect(target.startsWith('/admin/security/watchdog/events?')).toBe(true);
    const url = new URLSearchParams(target.split('?')[1]);
    expect(url.get('ev_src')).toBe('9.9.9.9');
    expect(url.get('ev_from')).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(url.has('ev_page')).toBe(false);
  });
});
