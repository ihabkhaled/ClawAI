import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { WATCHDOG_BLOCKS_REFRESH_MS } from '@/constants/watchdog-response.constants';
import { useTranslation } from '@/lib/i18n';
import {
  getWatchdogAutoBlock,
  setWatchdogAutoBlock,
} from '@/repositories/admin/security-watchdog-response.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogAutoBlockController } from '@/types/watchdog-response.types';
import { showToast } from '@/utilities';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** The auto-block switch and its health. */
export function useWatchdogAutoBlock(): WatchdogAutoBlockController {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.watchdogBlocks.overview(),
    queryFn: () => getWatchdogAutoBlock(),
    refetchInterval: WATCHDOG_BLOCKS_REFRESH_MS,
  });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => setWatchdogAutoBlock(enabled),
    onSuccess: () => {
      showToast.success({ title: t('adminWatchdog.response.saved') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogBlocks.all });
    },
    onError: (error: Error) => {
      showToast.apiError(error, t('adminWatchdog.response.saveFailed'));
    },
  });
  return {
    overview: {
      data: query.data ?? null,
      isLoading: query.isLoading,
      isError: query.isError,
      error: resolveWatchdogLoadError(query.error),
      retry: () => void query.refetch(),
    },
    setEnabled: (enabled) => toggle.mutate(enabled),
    isSaving: toggle.isPending,
  };
}
