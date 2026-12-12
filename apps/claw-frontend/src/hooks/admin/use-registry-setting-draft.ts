import { useCallback, useState } from 'react';

import { REGISTRY_SETTING_ISSUE_KEYS } from '@/constants/registry-settings.constants';
import { useTranslation } from '@/lib/i18n';
import type { UseRegistrySettingDraftReturn } from '@/types/registry-settings-ui.types';
import type { RegistrySettingValue, RegistrySettingView } from '@/types/registry-settings.types';
import { parseRegistryDraft, registryDraftText } from '@/utilities/registry-settings.utility';

/**
 * What the admin typed for one setting, and a reason. The value is checked against the definition the
 * server sent (type, options, min, max); nothing here knows a bound. The reason is required for every write.
 */
export function useRegistrySettingDraft(
  setting: RegistrySettingView,
): UseRegistrySettingDraftReturn {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(registryDraftText(setting.value));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const validate = useCallback((): RegistrySettingValue | null => {
    const parsed = parseRegistryDraft(setting, draft);
    if (!parsed.ok) {
      const bound = String(parsed.bound ?? '');
      setError(t(REGISTRY_SETTING_ISSUE_KEYS[parsed.issue], { min: bound, max: bound }));
      return null;
    }
    if (reason.trim() === '') {
      setError(t('registrySettings.form.reasonRequired'));
      return null;
    }
    setError(null);
    return parsed.value;
  }, [draft, reason, setting, t]);

  return { draft, setDraft, reason, setReason, error, validate };
}
