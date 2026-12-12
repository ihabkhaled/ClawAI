import { useCallback, useState } from 'react';

import { useReloadRegistrySettings } from '@/hooks/admin/use-reload-registry-settings';
import { useResetRegistrySetting } from '@/hooks/admin/use-reset-registry-setting';
import { useTranslation } from '@/lib/i18n';
import type { UseRegistrySettingResetFormReturn } from '@/types/registry-settings-ui.types';
import type { RegistrySettingView } from '@/types/registry-settings.types';

/** The reset confirmation of one setting: a reason, then `DELETE` with the version the admin saw. */
export function useRegistrySettingResetForm(
  scope: string,
  setting: RegistrySettingView,
  onClose: () => void,
): UseRegistrySettingResetFormReturn {
  const { t } = useTranslation();
  const reset = useResetRegistrySetting(scope, onClose);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { write, clearFailure } = reset;

  const submit = useCallback((): void => {
    if (reason.trim() === '') {
      setError(t('registrySettings.form.reasonRequired'));
      return;
    }
    setError(null);
    clearFailure();
    write(setting.key, { reason: reason.trim(), expectedVersion: setting.version });
  }, [clearFailure, reason, setting.key, setting.version, t, write]);

  const reload = useReloadRegistrySettings(scope, onClose);

  return {
    t,
    reason,
    setReason,
    error,
    isResetting: reset.isWriting,
    failure: reset.failure,
    submit,
    reload,
  };
}
