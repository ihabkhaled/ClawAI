import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { useTranslation } from '@/lib/i18n';
import { saveWatchdogAiSettings } from '@/repositories/admin/security-watchdog-response.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  WatchdogAiForm,
  WatchdogAiSettings,
  WatchdogAiSettingsFormController,
} from '@/types/watchdog-response.types';
import { showToast } from '@/utilities';
import { watchdogAiSaveErrorKey } from '@/utilities/watchdog-ai-error.utility';
import { isWatchdogAiFormValid, toWatchdogAiForm } from '@/utilities/watchdog-ai-form.utility';

/** The AI settings form. Until the admin types, it shows what is saved. */
export function useWatchdogAiSettingsForm(
  settings: WatchdogAiSettings | undefined,
): WatchdogAiSettingsFormController {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<WatchdogAiForm | null>(null);
  const form = draft ?? (settings ? toWatchdogAiForm(settings) : null);
  const mutation = useMutation({
    mutationFn: (value: WatchdogAiForm) => saveWatchdogAiSettings(value),
    onSuccess: async () => {
      showToast.success({ title: t('adminWatchdog.ai.saved') });
      await queryClient.invalidateQueries({ queryKey: queryKeys.watchdogAi.all });
      setDraft(null);
    },
    onError: (error: Error) => {
      const reason = watchdogAiSaveErrorKey(error);
      showToast.error({
        title: t('adminWatchdog.ai.saveFailed'),
        description: reason === null ? undefined : t(reason),
      });
    },
  });
  const isValid = form !== null && isWatchdogAiFormValid(form);
  return {
    form,
    isValid,
    isSaving: mutation.isPending,
    change: (patch) => {
      if (form !== null) {
        setDraft({ ...form, ...patch });
      }
    },
    save: () => {
      if (form !== null && isValid) {
        mutation.mutate(form);
      }
    },
  };
}
