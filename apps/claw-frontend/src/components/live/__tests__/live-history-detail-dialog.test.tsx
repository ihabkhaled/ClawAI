import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { LiveHistoryDetailDialog } from '@/components/live/live-history-detail-dialog';
import { LiveFeedEventKind, LiveMode, LiveSessionState, LiveSourceKind } from '@/enums/live.enum';
import type {
  LiveHistoryEvent,
  LiveHistoryItem,
  UseLiveHistoryDetailResult,
} from '@/types/live.types';
import { liveHistoryEventToCard } from '@/utilities/live-feed-store.utility';
import { liveHistoryClockOrigin } from '@/utilities/live-request.utility';

// 2026-11-29: a one-click video summary opened from history showed each card's clock time (when the
// server processed it) instead of its place in the video, which the live modal showed.

const VIDEO_START = 1_000_000_000;

const mocks = vi.hoisted(() => ({ detail: null as UseLiveHistoryDetailResult | null }));

vi.mock('@/hooks/live/use-live-history-detail', () => ({
  useLiveHistoryDetail: () => mocks.detail,
}));
vi.mock('@/components/live/live-card-enhance', () => ({ LiveCardEnhance: () => null }));
vi.mock('@/components/live/live-card-versions-popover', () => ({
  LiveCardVersionsPopover: () => null,
}));

function event(startAt: number): LiveHistoryEvent {
  return {
    id: 'e1',
    eventKey: null,
    kind: LiveFeedEventKind.SUMMARY,
    highlightType: null,
    startAt,
    endAt: null,
    importance: 0,
    confidence: null,
    title: 'Opening',
    body: 'The host introduces the guests.',
    evidence: null,
    version: 1,
    translated: false,
  };
}

function historyItem(summary: boolean | undefined, mediaStartAt?: number | null): LiveHistoryItem {
  return {
    id: 's1',
    runId: 'r1',
    streamId: 'st1',
    title: null,
    sourceKind: LiveSourceKind.HLS,
    sourceUrl: null,
    mode: LiveMode.AUDIO,
    language: 'en',
    state: LiveSessionState.DETACHED,
    startedAt: '2026-11-29T10:00:00.000Z',
    detachedAt: null,
    billedSeconds: 60,
    ...(summary === undefined ? {} : { summary }),
    ...(mediaStartAt === undefined ? {} : { mediaStartAt }),
  };
}

function showCardAt(startAt: number): void {
  mocks.detail = {
    t: (key: string) => key,
    locale: 'en',
    events: [liveHistoryEventToCard(event(startAt))],
    isLoading: false,
    isError: false,
    hasMore: false,
    loadMore: () => undefined,
  };
}

describe('LiveHistoryDetailDialog times', () => {
  it('shows a summary card as its place in the video', () => {
    showCardAt(VIDEO_START + 245_000);
    render(
      <LiveHistoryDetailDialog
        sessionId="s1"
        clockOrigin={VIDEO_START}
        canEnhance
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText('4:05')).toBeInTheDocument();
  });

  it('keeps the clock time for a live session', () => {
    const at = VIDEO_START + 245_000;
    showCardAt(at);
    render(
      <LiveHistoryDetailDialog sessionId="s1" clockOrigin={null} canEnhance onClose={vi.fn()} />,
    );
    expect(screen.queryByText('4:05')).not.toBeInTheDocument();
    expect(
      screen.getByText(new Intl.DateTimeFormat('en', { timeStyle: 'medium' }).format(at)),
    ).toBeInTheDocument();
  });
});

describe('liveHistoryClockOrigin', () => {
  it('is the video start of a summary and null for anything else', () => {
    expect(liveHistoryClockOrigin(historyItem(true, VIDEO_START))).toBe(VIDEO_START);
    expect(liveHistoryClockOrigin(historyItem(true, null))).toBeNull();
    expect(liveHistoryClockOrigin(historyItem(false, VIDEO_START))).toBeNull();
    // A live-service build that does not send the fields yet keeps clock times.
    expect(liveHistoryClockOrigin(historyItem(undefined))).toBeNull();
    expect(liveHistoryClockOrigin(undefined)).toBeNull();
  });
});
