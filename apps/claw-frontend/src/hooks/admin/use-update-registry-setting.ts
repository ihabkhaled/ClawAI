import { useRegistrySettingWrite } from '@/hooks/admin/use-registry-setting-write';
import { registrySettingsRepository } from '@/repositories/admin/registry-settings.repository';
import type { UseRegistrySettingUpdateReturn } from '@/types/registry-settings-ui.types';
import type { RegistrySettingUpdateRequest } from '@/types/registry-settings.types';

/** `PUT` one setting with the version the admin was looking at (`expectedVersion`) and a reason. */
export function useUpdateRegistrySetting(
  scope: string,
  onDone: () => void,
): UseRegistrySettingUpdateReturn {
  return useRegistrySettingWrite<RegistrySettingUpdateRequest>(
    scope,
    (key, body) => registrySettingsRepository.update(scope, key, body),
    'registrySettings.saved',
    onDone,
  );
}
