import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useTranslation } from '@/lib/i18n';
import { queryKeys } from '@/repositories/shared/query-keys';
import { abuseSettingsService } from '@/services/admin/abuse-settings.service';
import type { AbuseSettingChange, UseSaveAbuseSettingsReturn } from '@/types/admin-abuse.types';
import { showToast } from '@/utilities';

/**
 * PUTs the changed security.abuse.* keys, then reloads the settings so the form re-seeds from what
 * the server now holds. The toast copy is the Sign-up protection page's: same sentence, same page
 * family.
 */
export function useSaveAbuseSettings(): UseSaveAbuseSettingsReturn {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (changes: AbuseSettingChange[]) => abuseSettingsService.save(changes),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.systemSettings });
      if (result.failed.length === 0) {
        showToast.success({ title: t('adminSecurity.saved') });
      } else {
        showToast.error({ title: t('adminSecurity.saveFailed') });
      }
    },
    onError: (error: Error) => {
      showToast.apiError(error, t('adminSecurity.saveFailed'), { translate: t });
    },
  });
  return { save: mutation.mutate, isSaving: mutation.isPending };
}
