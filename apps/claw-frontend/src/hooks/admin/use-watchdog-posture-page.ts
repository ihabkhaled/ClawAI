import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { WATCHDOG_OPERATIONS_POLL_MS } from '@/constants/watchdog-operations.constants';
import { useTranslation } from '@/lib/i18n';
import {
  getWatchdogOpsStatus,
  getWatchdogPosture,
} from '@/repositories/admin/watchdog-operations.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogPosturePageController } from '@/types/watchdog-operations.types';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** The monthly score and what the operations jobs last found. */
export function useWatchdogPosturePage(): WatchdogPosturePageController {
  const { t } = useTranslation();
  const [month, setMonth] = useState<string | null>(null);
  const posture = useQuery({
    queryKey: queryKeys.watchdogOperations.posture(month),
    queryFn: () => getWatchdogPosture(month),
    refetchInterval: WATCHDOG_OPERATIONS_POLL_MS,
  });
  const status = useQuery({
    queryKey: queryKeys.watchdogOperations.status(),
    queryFn: getWatchdogOpsStatus,
    refetchInterval: WATCHDOG_OPERATIONS_POLL_MS,
  });
  return {
    t,
    posture: posture.isError ? null : (posture.data ?? null),
    postureQuery: {
      isLoading: posture.isLoading,
      isError: posture.isError,
      error: resolveWatchdogLoadError(posture.error),
      retry: () => void posture.refetch(),
    },
    onSelectMonth: setMonth,
    status: status.isError ? null : (status.data ?? null),
    statusQuery: {
      isLoading: status.isLoading,
      isError: status.isError,
      error: resolveWatchdogLoadError(status.error),
      retry: () => void status.refetch(),
    },
  };
}
