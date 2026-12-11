import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { Permission } from '@/enums';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useTranslation } from '@/lib/i18n';
import {
  getWatchdogRowFlagging,
  setWatchdogRowFlagging,
} from '@/repositories/admin/security-watchdog-row-flagging.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogRowFlaggingController } from '@/types/watchdog-row-flagging.types';
import { showToast } from '@/utilities';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** The row-level flagging switch of the Postgres watcher. */
export function useWatchdogRowFlagging(): WatchdogRowFlaggingController {
  const { t } = useTranslation();
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.watchdogRowFlagging.all,
    queryFn: () => getWatchdogRowFlagging(),
  });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => setWatchdogRowFlagging(enabled),
    onSuccess: () => {
      showToast.success({ title: t('adminWatchdog.rowFlagging.saved') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogRowFlagging.all });
    },
    onError: (error: Error) => {
      showToast.apiError(error, t('adminWatchdog.rowFlagging.saveFailed'));
    },
  });
  return {
    state: {
      data: query.data ?? null,
      isLoading: query.isLoading,
      isError: query.isError,
      error: resolveWatchdogLoadError(query.error),
      retry: () => void query.refetch(),
    },
    setEnabled: (enabled) => toggle.mutate(enabled),
    isSaving: toggle.isPending,
    canManage: can(Permission.ADMIN_SYSTEM_VIEW),
  };
}
