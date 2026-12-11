import { useQuery } from '@tanstack/react-query';

import { WATCHDOG_POLL_MS } from '@/constants/admin-watchdog.constants';
import { useWatchdogAlertAck } from '@/hooks/admin/use-watchdog-alert-ack';
import { useTranslation } from '@/lib/i18n';
import { getWatchdogOnCall } from '@/repositories/admin/watchdog-operations.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogOnCallPageController } from '@/types/watchdog-operations.types';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** The on-call view. A failed refresh shows the error: an old "nothing to do" would be a false calm. */
export function useWatchdogOnCallPage(): WatchdogOnCallPageController {
  const { t } = useTranslation();
  const { acknowledgingId, onAcknowledge } = useWatchdogAlertAck();
  const result = useQuery({
    queryKey: queryKeys.watchdogAlerts.onCall(),
    queryFn: getWatchdogOnCall,
    refetchInterval: WATCHDOG_POLL_MS,
  });
  return {
    t,
    data: result.isError ? null : (result.data ?? null),
    query: {
      isLoading: result.isLoading,
      isError: result.isError,
      error: resolveWatchdogLoadError(result.error),
      retry: () => void result.refetch(),
    },
    acknowledgingId,
    onAcknowledge,
  };
}
