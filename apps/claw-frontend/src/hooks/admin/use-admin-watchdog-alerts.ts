import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import {
  WATCHDOG_ALERTS_FETCH_LIMIT,
  WATCHDOG_POLL_MS,
} from '@/constants/admin-watchdog.constants';
import { useTranslation } from '@/lib/i18n';
import {
  acknowledgeWatchdogAlert,
  listWatchdogAlerts,
} from '@/repositories/admin/security-watchdog.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseAdminWatchdogAlertsResult } from '@/types/security-watchdog.types';
import { showToast } from '@/utilities';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** Unread watchdog alerts, with acknowledge. Acking removes the row from the list on the next refetch —
 * the server is the source of truth for "unread", never a client-side dismissal. */
export function useAdminWatchdogAlerts(): UseAdminWatchdogAlertsResult {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: queryKeys.watchdogAlerts.list(),
    queryFn: () => listWatchdogAlerts(WATCHDOG_ALERTS_FETCH_LIMIT),
    refetchInterval: WATCHDOG_POLL_MS,
    staleTime: 5_000,
  });

  const ackMutation = useMutation({
    mutationFn: (id: string) => acknowledgeWatchdogAlert(id),
    onMutate: (id: string) => setAcknowledgingId(id),
    onSuccess: () => {
      showToast.success({ title: t('adminWatchdog.alerts.acknowledged') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogAlerts.all });
    },
    onError: (err: Error) => {
      showToast.apiError(err, t('adminWatchdog.alerts.ackFailed'));
    },
    onSettled: () => setAcknowledgingId(null),
  });

  const onAcknowledge = useCallback(
    (id: string): void => {
      void ackMutation.mutateAsync(id).catch(() => {
        // already surfaced via onError; swallow the rejected promise here
      });
    },
    [ackMutation],
  );

  return {
    alerts: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    error: resolveWatchdogLoadError(query.error),
    retry: () => void query.refetch(),
    acknowledgingId,
    onAcknowledge,
  };
}
