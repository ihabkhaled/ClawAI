import { useQuery } from '@tanstack/react-query';

import { listWatchdogSuppressions } from '@/repositories/admin/security-watchdog-triage.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogSuppressionList } from '@/types/watchdog-triage.types';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

export function useWatchdogSuppressionRules(): WatchdogSuppressionList {
  const query = useQuery({
    queryKey: queryKeys.watchdogSuppressions.list(),
    queryFn: () => listWatchdogSuppressions(),
  });
  return {
    items: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    error: resolveWatchdogLoadError(query.error),
    retry: () => void query.refetch(),
  };
}
