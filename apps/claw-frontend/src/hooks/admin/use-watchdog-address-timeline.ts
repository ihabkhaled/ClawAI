import { useInfiniteQuery } from '@tanstack/react-query';

import { getWatchdogTimelinePage } from '@/repositories/admin/watchdog-timeline.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogTimelineController } from '@/types/watchdog-timeline.types';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';
import {
  buildWatchdogTimeline,
  hasOlderWatchdogTimelinePage,
} from '@/utilities/watchdog-timeline.utility';

/** What one address did, newest first, one page further back per `showOlder`. */
export function useWatchdogAddressTimeline(
  address: string,
  enabled: boolean,
): WatchdogTimelineController {
  const result = useInfiniteQuery({
    queryKey: queryKeys.watchdogAddresses.timeline(address),
    queryFn: ({ pageParam }) => getWatchdogTimelinePage(address, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last, pages) =>
      hasOlderWatchdogTimelinePage(last, pages.length) ? pages.length + 1 : undefined,
    enabled,
  });
  return {
    entries: buildWatchdogTimeline(result.data?.pages ?? [], address),
    isLoading: result.isLoading,
    isError: result.isError,
    error: resolveWatchdogLoadError(result.error),
    hasOlder: result.hasNextPage,
    isLoadingOlder: result.isFetchingNextPage,
    showOlder: () => void result.fetchNextPage(),
    // After a failed "older" load only that page is asked for again.
    retry: () => void (result.isFetchNextPageError ? result.fetchNextPage() : result.refetch()),
  };
}
