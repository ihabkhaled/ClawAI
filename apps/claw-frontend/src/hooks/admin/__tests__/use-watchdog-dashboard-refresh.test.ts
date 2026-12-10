import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { WatchdogResolution } from '@/enums/watchdog-resolution.enum';
import { useWatchdogAlertAck } from '@/hooks/admin/use-watchdog-alert-ack';
import { useWatchdogBulkAck } from '@/hooks/admin/use-watchdog-bulk-ack';
import { useWatchdogTriageResolve } from '@/hooks/admin/use-watchdog-triage-resolve';
import { useWatchdogTriageSnooze } from '@/hooks/admin/use-watchdog-triage-snooze';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogAlert } from '@/types/security-watchdog.types';

vi.mock('@/repositories/admin/security-watchdog.repository', () => ({
  acknowledgeWatchdogAlert: () => Promise.resolve({}),
}));
vi.mock('@/repositories/admin/security-watchdog-triage.repository', () => ({
  bulkAcknowledgeWatchdogAlerts: () => Promise.resolve({ acknowledged: 1 }),
  resolveWatchdogAlert: () => Promise.resolve({}),
  snoozeWatchdogAlert: () => Promise.resolve({}),
}));
vi.mock('@/utilities', () => ({ showToast: { success: vi.fn(), apiError: vi.fn() } }));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

/** Renders a hook and returns it with a spy on the cache invalidation. */
function setup<T>(hook: () => T): {
  result: { current: T };
  invalidate: ReturnType<typeof vi.spyOn>;
} {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }): ReactElement =>
    React.createElement(QueryClientProvider, { client }, children);
  const { result } = renderHook(hook, { wrapper });
  return { result, invalidate };
}

const dashboard = { queryKey: queryKeys.watchdogDashboard.all };

describe('watchdog alert mutations refresh the dashboard', () => {
  it('acknowledge', async () => {
    const { result, invalidate } = setup(() => useWatchdogAlertAck());
    act(() => result.current.onAcknowledge('a1'));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith(dashboard));
  });

  it('bulk acknowledge', async () => {
    const rows = [{ id: 'a1' } as WatchdogAlert];
    const { result, invalidate } = setup(() => useWatchdogBulkAck(rows));
    act(() => result.current.toggleAll());
    act(() => result.current.acknowledgeSelected());
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith(dashboard));
  });

  it('resolve', async () => {
    const { result, invalidate } = setup(() => useWatchdogTriageResolve('a1'));
    act(() => result.current.setReason('checked'));
    act(() => result.current.resolve(WatchdogResolution.FALSE_POSITIVE));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith(dashboard));
  });

  it('snooze', async () => {
    const { result, invalidate } = setup(() => useWatchdogTriageSnooze('a1'));
    act(() => result.current.snooze(60));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith(dashboard));
  });
});
