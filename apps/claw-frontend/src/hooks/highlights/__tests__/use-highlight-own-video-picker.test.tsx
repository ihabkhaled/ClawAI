import { HighlightErrorCode } from '@claw/shared-types';
import { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HighlightOwnVideoFilter } from '@/enums/highlight.enum';
import { useHighlightOwnVideoPicker } from '@/hooks/highlights/use-highlight-own-video-picker';
import { highlightYoutubeRepository } from '@/repositories/highlights/highlight-youtube.repository';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

import { createHighlightWrapper } from './highlight-query-wrapper';

vi.mock('@/repositories/highlights/highlight-youtube.repository', () => ({
  highlightYoutubeRepository: { listVideos: vi.fn(), listLiveStreams: vi.fn() },
}));

afterEach(() => vi.clearAllMocks());

const FIRST = {
  items: [{ videoId: 'aaaaaaaaaaa', title: 'First', durationSeconds: 65 }],
  nextCursor: 'p1',
};
const SECOND = {
  items: [{ videoId: 'bbbbbbbbbbb', title: 'Second', durationSeconds: null }],
  nextCursor: null,
};

function mount(onPickUrl = vi.fn()) {
  return {
    onPickUrl,
    ...renderHook(() => useHighlightOwnVideoPicker('acc-1', onPickUrl, englishT), {
      wrapper: createHighlightWrapper(),
    }),
  };
}

describe('useHighlightOwnVideoPicker', () => {
  it('asks the server for nothing until the picker is opened', () => {
    mount();

    expect(highlightYoutubeRepository.listVideos).not.toHaveBeenCalled();
  });

  it('lists the first page of the named channel when opened, then pages on with the cursor', async () => {
    vi.mocked(highlightYoutubeRepository.listVideos)
      .mockResolvedValueOnce(FIRST)
      .mockResolvedValueOnce(SECOND);
    const { result } = mount();

    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.videos).toHaveLength(1));
    expect(highlightYoutubeRepository.listVideos).toHaveBeenCalledWith('acc-1', null);
    expect(result.current.hasMore).toBe(true);

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.videos).toHaveLength(2));
    expect(highlightYoutubeRepository.listVideos).toHaveBeenLastCalledWith('acc-1', 'p1');
    expect(result.current.hasMore).toBe(false);
  });

  it('hands the watch address of the chosen video to the link field and closes', async () => {
    vi.mocked(highlightYoutubeRepository.listVideos).mockResolvedValue(SECOND);
    const { result, onPickUrl } = mount();
    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.videos).toHaveLength(1));

    act(() => result.current.pick('bbbbbbbbbbb'));

    expect(onPickUrl).toHaveBeenCalledWith('https://www.youtube.com/watch?v=bbbbbbbbbbb');
    expect(result.current.isOpen).toBe(false);
  });

  it('never builds an address from something that is not a video id', () => {
    const { result, onPickUrl } = mount();
    act(() => result.current.toggle());

    act(() => result.current.pick('x&list=other'));

    expect(onPickUrl).not.toHaveBeenCalled();
  });

  it('says it could not load for a failure of YouTube, and asks to reconnect for a refused grant', async () => {
    vi.mocked(highlightYoutubeRepository.listVideos).mockRejectedValueOnce(
      Object.assign(new Error('x'), { code: HighlightErrorCode.HIGHLIGHT_YOUTUBE_FAILED }),
    );
    const { result } = mount();
    act(() => result.current.toggle());
    await waitFor(() =>
      expect(result.current.errorMessage).toBe(
        'Your videos could not be loaded right now. Try again.',
      ),
    );

    vi.mocked(highlightYoutubeRepository.listVideos).mockRejectedValueOnce(
      Object.assign(new Error('x'), { code: HighlightErrorCode.HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED }),
    );
    act(() => result.current.retry());
    await waitFor(() =>
      expect(result.current.errorMessage).toBe(
        'Reconnect your YouTube channel and give upload access.',
      ),
    );
  });

  it('closing and opening again asks the server again: nothing is kept', async () => {
    vi.mocked(highlightYoutubeRepository.listVideos).mockResolvedValue(SECOND);
    const { result } = mount();

    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.videos).toHaveLength(1));
    act(() => result.current.toggle());
    act(() => result.current.toggle());

    await waitFor(() => expect(highlightYoutubeRepository.listVideos).toHaveBeenCalledTimes(2));
  });

  it('drops the list from the browser cache on close, even where answers stay fresh', async () => {
    vi.mocked(highlightYoutubeRepository.listVideos).mockResolvedValue(SECOND);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
    });
    const { result } = renderHook(() => useHighlightOwnVideoPicker('acc-1', vi.fn(), englishT), {
      wrapper: createHighlightWrapper(client),
    });
    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.videos).toHaveLength(1));

    act(() => result.current.toggle());

    const cached = client.getQueryCache().findAll({ queryKey: ['highlights'] });
    expect(cached.filter((query) => query.state.data !== undefined)).toEqual([]);
    act(() => result.current.toggle());
    await waitFor(() => expect(highlightYoutubeRepository.listVideos).toHaveBeenCalledTimes(2));
  });
});

describe('useHighlightOwnVideoPicker, live streams', () => {
  const STREAM = { videoId: 'sssssssssss', title: 'Stream', durationSeconds: 3600 };

  it('lists the videos first and asks for live streams only when that filter is chosen', async () => {
    vi.mocked(highlightYoutubeRepository.listVideos).mockResolvedValue(SECOND);
    vi.mocked(highlightYoutubeRepository.listLiveStreams).mockResolvedValue({
      items: [STREAM],
      nextCursor: null,
    });
    const { result } = mount();
    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.videos).toHaveLength(1));
    expect(result.current.filter).toBe(HighlightOwnVideoFilter.VIDEOS);
    expect(highlightYoutubeRepository.listLiveStreams).not.toHaveBeenCalled();

    act(() => result.current.setFilter(HighlightOwnVideoFilter.LIVE));

    await waitFor(() => expect(result.current.videos).toEqual([STREAM]));
    expect(highlightYoutubeRepository.listLiveStreams).toHaveBeenCalledWith('acc-1', null);
  });

  it('shows a stream once when two pages name it', async () => {
    vi.mocked(highlightYoutubeRepository.listLiveStreams)
      .mockResolvedValueOnce({ items: [STREAM], nextCursor: 'p1' })
      .mockResolvedValueOnce({ items: [STREAM], nextCursor: null });
    vi.mocked(highlightYoutubeRepository.listVideos).mockResolvedValue(SECOND);
    const { result } = mount();
    act(() => result.current.toggle());
    act(() => result.current.setFilter(HighlightOwnVideoFilter.LIVE));
    await waitFor(() => expect(result.current.hasMore).toBe(true));

    act(() => result.current.loadMore());

    await waitFor(() => expect(result.current.hasMore).toBe(false));
    expect(result.current.videos).toEqual([STREAM]);
  });

  it('says when the channel cannot stream live, and the video list stays usable', async () => {
    vi.mocked(highlightYoutubeRepository.listVideos).mockResolvedValue(SECOND);
    vi.mocked(highlightYoutubeRepository.listLiveStreams).mockResolvedValue({
      items: [],
      nextCursor: null,
      liveStreamingNotEnabled: true,
    });
    const { result } = mount();
    act(() => result.current.toggle());
    act(() => result.current.setFilter(HighlightOwnVideoFilter.LIVE));
    await waitFor(() => expect(result.current.isLiveNotEnabled).toBe(true));

    act(() => result.current.setFilter(HighlightOwnVideoFilter.VIDEOS));

    await waitFor(() => expect(result.current.videos).toHaveLength(1));
    expect(result.current.isLiveNotEnabled).toBe(false);
    expect(result.current.errorMessage).toBeNull();
  });
});
