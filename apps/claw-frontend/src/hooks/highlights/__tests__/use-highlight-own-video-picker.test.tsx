import { HighlightErrorCode } from '@claw/shared-types';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useHighlightOwnVideoPicker } from '@/hooks/highlights/use-highlight-own-video-picker';
import { highlightYoutubeRepository } from '@/repositories/highlights/highlight-youtube.repository';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

import { createHighlightWrapper } from './highlight-query-wrapper';

vi.mock('@/repositories/highlights/highlight-youtube.repository', () => ({
  highlightYoutubeRepository: { listVideos: vi.fn() },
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
});
