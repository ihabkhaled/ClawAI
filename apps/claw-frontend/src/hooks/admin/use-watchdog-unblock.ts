import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { useTranslation } from '@/lib/i18n';
import { unblockWatchdogAddress } from '@/repositories/admin/security-watchdog-response.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogBlock, WatchdogBlocksPageController } from '@/types/watchdog-response.types';
import { showToast } from '@/utilities';

/** Unblocking asks first: `pending` is the block the confirmation dialog is about. */
export function useWatchdogUnblock(): WatchdogBlocksPageController['unblock'] {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<WatchdogBlock | null>(null);
  const mutation = useMutation({
    mutationFn: (id: string) => unblockWatchdogAddress(id),
    onSuccess: () => {
      setPending(null);
      showToast.success({ title: t('adminWatchdog.response.unblocked') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogBlocks.all });
    },
    onError: (error: Error) => {
      showToast.apiError(error, t('adminWatchdog.response.unblockFailed'));
    },
  });
  return {
    pending,
    isRunning: mutation.isPending,
    ask: setPending,
    cancel: () => setPending(null),
    confirm: () => {
      if (pending !== null) {
        mutation.mutate(pending.id);
      }
    },
  };
}
