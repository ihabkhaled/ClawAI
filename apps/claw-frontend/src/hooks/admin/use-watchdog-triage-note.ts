import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { useTranslation } from '@/lib/i18n';
import { addWatchdogNote } from '@/repositories/admin/security-watchdog-triage.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogNoteController } from '@/types/watchdog-triage.types';
import { showToast } from '@/utilities';

/** Adds one note to an alert; the draft is kept when the request fails. */
export function useWatchdogTriageNote(alertId: string): WatchdogNoteController {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');
  const mutation = useMutation({
    mutationFn: (text: string) => addWatchdogNote(alertId, text),
    onSuccess: () => {
      setDraft('');
      showToast.success({ title: t('adminWatchdog.triage.notes.added') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogTriage.alert(alertId) });
    },
    onError: (error: Error) => {
      showToast.apiError(error, t('adminWatchdog.triage.notes.failed'));
    },
  });
  const text = draft.trim();
  const canSubmit = text !== '' && !mutation.isPending;
  return {
    draft,
    setDraft,
    canSubmit,
    isPending: mutation.isPending,
    submit: () => {
      if (canSubmit) {
        mutation.mutate(text);
      }
    },
  };
}
