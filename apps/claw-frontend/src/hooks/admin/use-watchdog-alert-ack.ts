import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import { useTranslation } from '@/lib/i18n';
import { acknowledgeWatchdogAlert } from '@/repositories/admin/security-watchdog.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogAlertAckController } from '@/types/watchdog-explorer.types';
import { showToast } from '@/utilities';

/** Acknowledges one alert; the server stays the source of truth, so the list is refetched. */
export function useWatchdogAlertAck(): WatchdogAlertAckController {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (id: string) => acknowledgeWatchdogAlert(id),
    onMutate: (id: string) => setAcknowledgingId(id),
    onSuccess: () => {
      showToast.success({ title: t('adminWatchdog.alerts.acknowledged') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogAlerts.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogDashboard.all });
    },
    onError: (err: Error) => {
      showToast.apiError(err, t('adminWatchdog.alerts.ackFailed'));
    },
    onSettled: () => setAcknowledgingId(null),
  });

  const onAcknowledge = useCallback(
    (id: string): void => {
      void mutation.mutateAsync(id).catch(() => {
        // already surfaced via onError; swallow the rejected promise here
      });
    },
    [mutation],
  );

  return { acknowledgingId, onAcknowledge };
}
