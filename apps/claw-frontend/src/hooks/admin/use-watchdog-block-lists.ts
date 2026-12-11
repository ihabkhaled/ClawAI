import { useQuery } from '@tanstack/react-query';

import { WATCHDOG_BLOCKS_REFRESH_MS } from '@/constants/watchdog-response.constants';
import { listWatchdogBlocks } from '@/repositories/admin/security-watchdog-response.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogBlocksPageController } from '@/types/watchdog-response.types';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

export function useWatchdogBlockLists(): WatchdogBlocksPageController['lists'] {
  const query = useQuery({
    queryKey: queryKeys.watchdogBlocks.list(),
    queryFn: () => listWatchdogBlocks(),
    refetchInterval: WATCHDOG_BLOCKS_REFRESH_MS,
  });
  return {
    data: query.data ?? { active: [], history: [] },
    isLoading: query.isLoading,
    isError: query.isError,
    error: resolveWatchdogLoadError(query.error),
    retry: () => void query.refetch(),
  };
}
