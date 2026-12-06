import { useQuery } from '@tanstack/react-query';

import {
  WATCHDOG_ACTIONS_FETCH_LIMIT,
  WATCHDOG_POLL_MS,
} from '@/constants/admin-watchdog.constants';
import { listWatchdogActions } from '@/repositories/admin/security-watchdog.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseAdminWatchdogActionsResult } from '@/types/security-watchdog.types';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** Recent `watchdog_actions` rows, dry-run included, newest first (the server's own order). This is a
 * read-only review surface: nothing here ever turns auto-action on. */
export function useAdminWatchdogActions(): UseAdminWatchdogActionsResult {
  const query = useQuery({
    queryKey: queryKeys.watchdogActions.list(),
    queryFn: () => listWatchdogActions({ limit: WATCHDOG_ACTIONS_FETCH_LIMIT }),
    refetchInterval: WATCHDOG_POLL_MS,
    staleTime: 5_000,
  });

  return {
    actions: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    error: resolveWatchdogLoadError(query.error),
    retry: () => void query.refetch(),
  };
}
