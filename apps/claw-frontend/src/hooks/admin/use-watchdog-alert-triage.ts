import { useQuery } from '@tanstack/react-query';

import { Permission } from '@/enums';
import { useWatchdogTriageNote } from '@/hooks/admin/use-watchdog-triage-note';
import { useWatchdogTriageResolve } from '@/hooks/admin/use-watchdog-triage-resolve';
import { useWatchdogTriageSnooze } from '@/hooks/admin/use-watchdog-triage-snooze';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { getWatchdogTriage } from '@/repositories/admin/security-watchdog-triage.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogAlertTriageController } from '@/types/watchdog-triage.types';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** Controller of the triage block inside one expanded alert. Same permission as acknowledge. */
export function useWatchdogAlertTriage(alertId: string): WatchdogAlertTriageController {
  const { can } = usePermissions();
  const note = useWatchdogTriageNote(alertId);
  const snooze = useWatchdogTriageSnooze(alertId);
  const resolve = useWatchdogTriageResolve(alertId);
  const query = useQuery({
    queryKey: queryKeys.watchdogTriage.alert(alertId),
    queryFn: () => getWatchdogTriage(alertId),
  });
  return {
    data: query.data ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    error: resolveWatchdogLoadError(query.error),
    retry: () => void query.refetch(),
    canTriage: can(Permission.ADMIN_SYSTEM_VIEW),
    note,
    snooze,
    resolve,
  };
}
