import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';

import { registrySettingsRepository } from '@/repositories/admin/registry-settings.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseRegistrySettingsReturn } from '@/types/registry-settings-ui.types';

/**
 * Every definition one service scope serves, with its value, default, version and bounds (ADMIN_SYSTEM_VIEW).
 * No refetch on focus: an open edit dialog must not lose what the admin typed.
 */
export function useRegistrySettings(scope: string, enabled: boolean): UseRegistrySettingsReturn {
  const query = useQuery({
    queryKey: queryKeys.admin.registrySettings(scope),
    queryFn: () => registrySettingsRepository.list(scope),
    enabled,
    refetchOnWindowFocus: false,
  });
  const refetch = useCallback((): void => {
    void query.refetch();
  }, [query]);
  return {
    items: query.data?.items ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    refetch,
  };
}
