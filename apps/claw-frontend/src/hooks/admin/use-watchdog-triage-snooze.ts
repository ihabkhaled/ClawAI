import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useTranslation } from '@/lib/i18n';
import { snoozeWatchdogAlert } from '@/repositories/admin/security-watchdog-triage.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogSnoozeController } from '@/types/watchdog-triage.types';
import { showToast } from '@/utilities';

export function useWatchdogTriageSnooze(alertId: string): WatchdogSnoozeController {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (minutes: number) => snoozeWatchdogAlert(alertId, minutes),
    onSuccess: () => {
      showToast.success({ title: t('adminWatchdog.triage.snooze.done') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogTriage.alert(alertId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogAlerts.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogDashboard.all });
    },
    onError: (error: Error) => {
      showToast.apiError(error, t('adminWatchdog.triage.snooze.failed'));
    },
  });
  return { isPending: mutation.isPending, snooze: (minutes) => mutation.mutate(minutes) };
}
