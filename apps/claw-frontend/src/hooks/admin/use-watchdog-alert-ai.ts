import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useTranslation } from '@/lib/i18n';
import {
  analyseWatchdogAlert,
  getWatchdogAlertAnalysis,
} from '@/repositories/admin/security-watchdog-response.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogAlertAiController } from '@/types/watchdog-response.types';
import { showToast } from '@/utilities';
import { watchdogAiErrorKey } from '@/utilities/watchdog-ai-error.utility';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** The AI explanation of one alert, and the button that asks for one. */
export function useWatchdogAlertAi(alertId: string): WatchdogAlertAiController {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const key = queryKeys.watchdogAi.alert(alertId);
  const query = useQuery({ queryKey: key, queryFn: () => getWatchdogAlertAnalysis(alertId) });
  const mutation = useMutation({
    mutationFn: () => analyseWatchdogAlert(alertId),
    onSuccess: (data) => {
      queryClient.setQueryData(key, data);
    },
    onError: (error: Error) => {
      const known = watchdogAiErrorKey(error);
      if (known === null) {
        showToast.apiError(error, t('adminWatchdog.ai.analyseFailed'));
        return;
      }
      showToast.error({ title: t(known) });
    },
  });
  return {
    data: query.data ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    error: resolveWatchdogLoadError(query.error),
    retry: () => void query.refetch(),
    analyse: () => mutation.mutate(),
    isAnalysing: mutation.isPending,
  };
}
