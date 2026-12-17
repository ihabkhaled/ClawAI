import { useMutation, useQueryClient } from '@tanstack/react-query';

import { DEEP_RESEARCH_PUBLIC_SETTING_KEY } from '@/constants/deep-research-hub.constants';
import { Permission } from '@/enums';
import { useSystemSettings } from '@/hooks/admin/use-system-settings';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useTranslation } from '@/lib/i18n';
import { systemSettingsRepository } from '@/repositories/admin/system-settings.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseDeepResearchPublicSwitchReturn } from '@/types/deep-research-hub.types';
import { showToast } from '@/utilities/toast.utility';

/**
 * The `deep_research.public` platform setting: whether billing and pricing show the Deep research line of a plan.
 * Reading is ADMIN_SYSTEM_VIEW and writing ADMIN_CREDIT_MANAGE, both checked again by the server, which also
 * writes the audit line of the change.
 */
export function useDeepResearchPublicSwitch(): UseDeepResearchPublicSwitchReturn {
  const { t } = useTranslation();
  const { can } = usePermissions();
  const client = useQueryClient();
  const settings = useSystemSettings();
  const canRead = can(Permission.ADMIN_SYSTEM_VIEW);
  const canWrite = can(Permission.ADMIN_CREDIT_MANAGE);
  const write = useMutation({
    mutationFn: (next: boolean) =>
      systemSettingsRepository.set(DEEP_RESEARCH_PUBLIC_SETTING_KEY, next ? 'true' : 'false'),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: queryKeys.admin.systemSettings });
      showToast.success({ description: t('deepResearchHub.publicSwitch.saved') });
    },
    onError: () => showToast.error({ description: t('deepResearchHub.publicSwitch.saveFailed') }),
  });
  const row = settings.settings?.find((item) => item.key === DEEP_RESEARCH_PUBLIC_SETTING_KEY);
  return {
    // No row means the platform default: off.
    isOn: settings.settings === undefined ? null : row?.value.trim().toLowerCase() === 'true',
    canRead,
    canWrite,
    isError: settings.isError,
    isSaving: write.isPending,
    change: (next) => write.mutate(next),
  };
}
