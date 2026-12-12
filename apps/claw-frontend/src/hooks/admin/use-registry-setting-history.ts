import { useQuery } from '@tanstack/react-query';

import { useTranslation } from '@/lib/i18n';
import { registrySettingsRepository } from '@/repositories/admin/registry-settings.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseRegistrySettingHistoryReturn } from '@/types/registry-settings-ui.types';

/** Who changed one setting, when, from what to what, and why. Newest first as the server orders it. */
export function useRegistrySettingHistory(
  scope: string,
  key: string,
): UseRegistrySettingHistoryReturn {
  const { t, locale } = useTranslation();
  const query = useQuery({
    queryKey: queryKeys.admin.registrySettingHistory(scope, key),
    queryFn: () => registrySettingsRepository.history(scope, key),
    refetchOnWindowFocus: false,
  });
  return {
    t,
    locale,
    entries: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
  };
}
