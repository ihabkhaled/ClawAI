import { useInfiniteQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';

import { HIGHLIGHT_PICKER_CHANNEL_ERROR_CODES } from '@/constants/highlight.constants';
import { HighlightOwnVideoFilter } from '@/enums/highlight.enum';
import { useDropYoutubeVideosOnClose } from '@/hooks/highlights/use-drop-youtube-videos-on-close';
import { highlightYoutubeRepository } from '@/repositories/highlights/highlight-youtube.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import type { UseHighlightOwnVideoPickerResult } from '@/types/highlight.types';
import {
  highlightErrorCodeOf,
  highlightErrorMessageKey,
} from '@/utilities/highlight-format.utility';
import { highlightYoutubeWatchUrl } from '@/utilities/highlight-youtube.utility';

/**
 * The connected channel's own uploads or finished live streams, listed only while the picker is open
 * and dropped from the browser's cache as soon as it closes (the server keeps nothing either).
 * Choosing one fills the link field and runs the normal link check: the link path is unchanged
 * (ADR-260).
 */
export function useHighlightOwnVideoPicker(
  accountId: string,
  onPickUrl: (watchUrl: string) => void,
  t: TranslateFunction,
): UseHighlightOwnVideoPickerResult {
  const [isOpen, setIsOpen] = useState(false);
  const [filter, setActiveFilter] = useState(HighlightOwnVideoFilter.VIDEOS);
  const query = useInfiniteQuery({
    queryKey: queryKeys.highlights.youtubeVideos(accountId, filter),
    queryFn: ({ pageParam }) =>
      filter === HighlightOwnVideoFilter.LIVE
        ? highlightYoutubeRepository.listLiveStreams(accountId, pageParam)
        : highlightYoutubeRepository.listVideos(accountId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: isOpen,
    gcTime: 0,
    retry: false,
  });
  useDropYoutubeVideosOnClose(isOpen);
  // Google may name an entry on two pages (the list moves while the user pages): shown once.
  const videos = useMemo(() => {
    const items = query.data?.pages.flatMap((page) => page.items) ?? [];
    return [...new Map(items.map((item) => [item.videoId, item])).values()];
  }, [query.data]);
  const { fetchNextPage, refetch } = query;
  const code = query.isError ? highlightErrorCodeOf(query.error) : null;
  const errorKey =
    code !== null && HIGHLIGHT_PICKER_CHANNEL_ERROR_CODES.has(code)
      ? highlightErrorMessageKey(code)
      : 'highlights.youtube.pickerError';

  return {
    isOpen,
    toggle: useCallback((): void => setIsOpen((open) => !open), []),
    filter,
    setFilter: useCallback(
      (next: string): void =>
        setActiveFilter(
          next === HighlightOwnVideoFilter.LIVE
            ? HighlightOwnVideoFilter.LIVE
            : HighlightOwnVideoFilter.VIDEOS,
        ),
      [],
    ),
    isLiveNotEnabled: query.data?.pages.some((page) => page.liveStreamingNotEnabled) ?? false,
    videos,
    isLoading: isOpen && query.isLoading,
    errorMessage: query.isError ? t(errorKey) : null,
    hasMore: query.hasNextPage,
    isLoadingMore: query.isFetchingNextPage,
    loadMore: useCallback((): void => void fetchNextPage(), [fetchNextPage]),
    retry: useCallback((): void => void refetch(), [refetch]),
    pick: (videoId) => {
      const address = highlightYoutubeWatchUrl(videoId);
      if (address !== null) {
        onPickUrl(address);
        setIsOpen(false);
      }
    },
  };
}
