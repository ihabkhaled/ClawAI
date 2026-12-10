import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { useTranslation } from '@/lib/i18n';
import { revokeWatchdogSuppression } from '@/repositories/admin/security-watchdog-triage.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  WatchdogSuppression,
  WatchdogSuppressionRevokeController,
} from '@/types/watchdog-triage.types';
import { showToast } from '@/utilities';

/** Revoking asks first: `pending` is the rule the confirmation dialog is about. */
export function useWatchdogSuppressionRevoke(): WatchdogSuppressionRevokeController {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<WatchdogSuppression | null>(null);
  const mutation = useMutation({
    mutationFn: (id: string) => revokeWatchdogSuppression(id),
    onSuccess: () => {
      setPending(null);
      showToast.success({ title: t('adminWatchdog.triage.suppressions.revokeDone') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogSuppressions.all });
    },
    onError: (error: Error) => {
      showToast.apiError(error, t('adminWatchdog.triage.suppressions.revokeFailed'));
    },
  });
  return {
    pending,
    isRevoking: mutation.isPending,
    ask: setPending,
    cancel: () => setPending(null),
    confirm: () => {
      if (pending !== null) {
        mutation.mutate(pending.id);
      }
    },
  };
}
