import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { WATCHDOG_EMPTY_SUPPRESSION_DRAFT } from '@/constants/watchdog-triage.constants';
import { useTranslation } from '@/lib/i18n';
import { createWatchdogSuppression } from '@/repositories/admin/security-watchdog-triage.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  WatchdogNewSuppression,
  WatchdogSuppressionDraft,
  WatchdogSuppressionFormController,
} from '@/types/watchdog-triage.types';
import { showToast } from '@/utilities';
import { toWatchdogNewSuppression } from '@/utilities/watchdog-triage.utility';

export function useWatchdogSuppressionForm(): WatchdogSuppressionFormController {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<WatchdogSuppressionDraft>(WATCHDOG_EMPTY_SUPPRESSION_DRAFT);
  const mutation = useMutation({
    mutationFn: (body: WatchdogNewSuppression) => createWatchdogSuppression(body),
    onSuccess: () => {
      setDraft(WATCHDOG_EMPTY_SUPPRESSION_DRAFT);
      showToast.success({ title: t('adminWatchdog.triage.suppressions.created') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogSuppressions.all });
    },
    onError: (error: Error) => {
      showToast.apiError(error, t('adminWatchdog.triage.suppressions.createFailed'));
    },
  });
  const body = toWatchdogNewSuppression(draft);
  return {
    draft,
    setField: (field, value) => setDraft((current) => ({ ...current, [field]: value })),
    canSubmit: body !== null && !mutation.isPending,
    isPending: mutation.isPending,
    submit: () => {
      if (body !== null && !mutation.isPending) {
        mutation.mutate(body);
      }
    },
  };
}
