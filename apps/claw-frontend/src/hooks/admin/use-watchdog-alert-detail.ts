import { useQuery } from '@tanstack/react-query';

import { useWatchdogCopy } from '@/hooks/admin/use-watchdog-copy';
import { getWatchdogAlertDetail } from '@/repositories/admin/security-watchdog.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogAlertDetailController } from '@/types/watchdog-attack.types';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** The detail of the expanded alert; nothing is fetched while no row is open. */
export function useWatchdogAlertDetail(id: string | null): WatchdogAlertDetailController {
  const copy = useWatchdogCopy();
  const result = useQuery({
    queryKey: queryKeys.watchdogAlerts.detail(id ?? ''),
    queryFn: () => getWatchdogAlertDetail(id ?? ''),
    enabled: id !== null,
  });
  return {
    data: result.data ?? null,
    isLoading: result.isLoading,
    isError: result.isError,
    error: resolveWatchdogLoadError(result.error),
    retry: () => void result.refetch(),
    copy,
  };
}
