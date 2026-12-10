import { useQuery } from '@tanstack/react-query';

import { listWatchdogFalsePositives } from '@/repositories/admin/security-watchdog-triage.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogFalsePositiveList } from '@/types/watchdog-triage.types';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

export function useWatchdogFalsePositives(): WatchdogFalsePositiveList {
  const query = useQuery({
    queryKey: queryKeys.watchdogSuppressions.falsePositives(),
    queryFn: () => listWatchdogFalsePositives(),
  });
  return {
    items: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    error: resolveWatchdogLoadError(query.error),
    retry: () => void query.refetch(),
  };
}
