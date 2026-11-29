import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { LiveMode, LiveSessionState, LiveSourceKind } from '@/enums/live.enum';
import { useLivePage } from '@/hooks/live/use-live-page';
import type { LiveHistoryItem } from '@/types/live.types';

// 2026-11-29: the history dialog of a one-click video summary must read card times as offsets from
// the video start, the way the live modal does. The page controller hands that origin to the dialog.

const VIDEO_START = 1_000_000_000;

function item(id: string, summary: boolean): LiveHistoryItem {
  return {
    id,
    runId: `r-${id}`,
    streamId: `st-${id}`,
    title: null,
    sourceKind: LiveSourceKind.HLS,
    sourceUrl: null,
    mode: LiveMode.AUDIO,
    language: 'en',
    state: LiveSessionState.DETACHED,
    startedAt: '2026-11-29T10:00:00.000Z',
    detachedAt: null,
    billedSeconds: 60,
    summary,
    mediaStartAt: summary ? VIDEO_START : null,
  };
}

vi.mock('@/hooks/live/use-live-history', () => ({
  useLiveHistory: () => ({
    items: [item('summary', true), item('live', false)],
    isLoading: false,
    isError: false,
    hasMore: false,
    isLoadingMore: false,
    loadMore: () => undefined,
    retry: () => undefined,
  }),
}));
vi.mock('@/hooks/live/use-live-history-actions', () => ({ useLiveHistoryActions: () => ({}) }));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));
vi.mock('@/hooks/live/use-live-usage', () => ({ useLiveUsage: () => ({ usage: null }) }));
vi.mock('@/hooks/live/use-live-start-form', () => ({
  useLiveStartForm: () => ({ resolution: null, buildSessionInput: () => null }),
}));

function wrapper({ children }: { children: ReactNode }): ReactElement {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

describe('useLivePage history clock', () => {
  it('gives the dialog the video start of a summary and null for a live session', () => {
    const { result } = renderHook(() => useLivePage(), { wrapper });
    expect(result.current.detailClockOrigin).toBeNull();

    act(() => result.current.openDetail('summary'));
    expect(result.current.detailClockOrigin).toBe(VIDEO_START);

    act(() => result.current.openDetail('live'));
    expect(result.current.detailClockOrigin).toBeNull();

    act(() => result.current.closeDetail());
    expect(result.current.detailClockOrigin).toBeNull();
  });
});
