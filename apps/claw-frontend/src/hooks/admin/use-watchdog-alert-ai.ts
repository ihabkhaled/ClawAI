import { useQuery } from '@tanstack/react-query';

import { getWatchdogAlertAnalysis } from '@/repositories/admin/security-watchdog-response.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogAlertAiController } from '@/types/watchdog-response.types';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** The AI explanation of one alert. The watchdog makes it; the screen only reads it. */
export function useWatchdogAlertAi(alertId: string): WatchdogAlertAiController {
  const query = useQuery({
    queryKey: queryKeys.watchdogAi.alert(alertId),
    queryFn: () => getWatchdogAlertAnalysis(alertId),
  });
  return {
    data: query.data ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    error: resolveWatchdogLoadError(query.error),
    retry: () => void query.refetch(),
  };
}
