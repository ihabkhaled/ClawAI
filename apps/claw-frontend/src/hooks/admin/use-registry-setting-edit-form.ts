import { useCallback, useState } from 'react';

import { RegistrySettingDanger } from '@/enums/registry-setting.enum';
import { useRegistrySettingDraft } from '@/hooks/admin/use-registry-setting-draft';
import { useReloadRegistrySettings } from '@/hooks/admin/use-reload-registry-settings';
import { useUpdateRegistrySetting } from '@/hooks/admin/use-update-registry-setting';
import { useTranslation } from '@/lib/i18n';
import type { UseRegistrySettingEditFormReturn } from '@/types/registry-settings-ui.types';
import type { RegistrySettingView } from '@/types/registry-settings.types';

/**
 * The edit dialog of one setting. A danger-tier key asks for a confirmation after the value and reason
 * pass; the save sends the version the admin saw, so a change made meanwhile comes back as a conflict.
 */
export function useRegistrySettingEditForm(
  scope: string,
  setting: RegistrySettingView,
  onClose: () => void,
): UseRegistrySettingEditFormReturn {
  const { t } = useTranslation();
  const form = useRegistrySettingDraft(setting);
  const update = useUpdateRegistrySetting(scope, onClose);
  const [isConfirming, setConfirming] = useState(false);
  const { validate } = form;
  const { write, clearFailure } = update;

  const send = useCallback((): void => {
    const value = validate();
    setConfirming(false);
    if (value !== null) {
      clearFailure();
      write(setting.key, { value, reason: form.reason.trim(), expectedVersion: setting.version });
    }
  }, [clearFailure, form.reason, setting.key, setting.version, validate, write]);

  const submit = useCallback((): void => {
    if (setting.danger === RegistrySettingDanger.None) {
      send();
    } else if (validate() !== null) {
      setConfirming(true);
    }
  }, [send, setting.danger, validate]);

  const reload = useReloadRegistrySettings(scope, onClose);

  return {
    ...form,
    t,
    isSaving: update.isWriting,
    failure: update.failure,
    isConfirming,
    setConfirming,
    submit,
    confirm: send,
    reload,
  };
}
