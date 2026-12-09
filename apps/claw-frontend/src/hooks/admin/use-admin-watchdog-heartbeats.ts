import { useQuery } from '@tanstack/react-query';

import { WATCHDOG_POLL_MS } from '@/constants/admin-watchdog.constants';
import { listWatchdogHeartbeats } from '@/repositories/admin/security-watchdog.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseAdminWatchdogHeartbeatsResult } from '@/types/security-watchdog.types';
import { buildWatchdogHeartbeatRows } from '@/utilities/watchdog-heartbeat.utility';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/**
 * The status strip. Polls so a watcher that dies between page loads still turns red while the admin is
 * looking at the page, not only after a refresh. The ten domains always render, even before the backend
 * ships `GET /admin/watchdog/heartbeats` — see the repository's note.
 */
export function useAdminWatchdogHeartbeats(): UseAdminWatchdogHeartbeatsResult {
  const query = useQuery({
    queryKey: queryKeys.watchdogHeartbeats.list(),
    queryFn: () => listWatchdogHeartbeats(),
    refetchInterval: WATCHDOG_POLL_MS,
    staleTime: 5_000,
  });

  return {
    rows: buildWatchdogHeartbeatRows(query.data ?? []),
    isLoading: query.isLoading,
    isError: query.isError,
    error: resolveWatchdogLoadError(query.error),
    retry: () => void query.refetch(),
  };
}
