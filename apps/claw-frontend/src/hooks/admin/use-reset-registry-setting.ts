import { useRegistrySettingWrite } from '@/hooks/admin/use-registry-setting-write';
import { registrySettingsRepository } from '@/repositories/admin/registry-settings.repository';
import type { UseRegistrySettingResetReturn } from '@/types/registry-settings-ui.types';
import type { RegistrySettingResetRequest } from '@/types/registry-settings.types';

/** `DELETE` one setting's stored value: the seeded default applies again. */
export function useResetRegistrySetting(
  scope: string,
  onDone: () => void,
): UseRegistrySettingResetReturn {
  return useRegistrySettingWrite<RegistrySettingResetRequest>(
    scope,
    (key, body) => registrySettingsRepository.reset(scope, key, body),
    'registrySettings.resetDone',
    onDone,
  );
}
