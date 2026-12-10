import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import type { WatchdogResolution } from '@/enums/watchdog-resolution.enum';
import { useTranslation } from '@/lib/i18n';
import { resolveWatchdogAlert } from '@/repositories/admin/security-watchdog-triage.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogResolveController } from '@/types/watchdog-triage.types';
import { showToast } from '@/utilities';

/** Marks an alert as a false positive or handled. A reason is required. */
export function useWatchdogTriageResolve(alertId: string): WatchdogResolveController {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const mutation = useMutation({
    mutationFn: (resolution: WatchdogResolution) =>
      resolveWatchdogAlert(alertId, resolution, reason.trim()),
    onSuccess: () => {
      setReason('');
      showToast.success({ title: t('adminWatchdog.triage.resolve.done') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogTriage.alert(alertId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogSuppressions.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogAlerts.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogDashboard.all });
    },
    onError: (error: Error) => {
      showToast.apiError(error, t('adminWatchdog.triage.resolve.failed'));
    },
  });
  const canSubmit = reason.trim() !== '' && !mutation.isPending;
  return {
    reason,
    setReason,
    canSubmit,
    isPending: mutation.isPending,
    resolve: (resolution) => {
      if (canSubmit) {
        mutation.mutate(resolution);
      }
    },
  };
}
