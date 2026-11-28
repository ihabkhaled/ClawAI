import { useCallback, useEffect, useMemo, useState } from 'react';

import type { AbuseSettingKey } from '@/enums/abuse-setting-key.enum';
import type {
  AbuseSettingErrors,
  AbuseSettingValues,
  UseAbuseSettingsFormReturn,
} from '@/types/admin-abuse.types';
import type { SystemSettingView } from '@/types/admin-security-settings.types';
import {
  buildAbuseSettingValues,
  collectAbuseSettingChanges,
  validateAbuseSettings,
} from '@/utilities/admin-abuse-settings.utility';

/**
 * Field values of the Abuse protection page. Re-seeded whenever the server data changes (first
 * load, and the refetch after a save).
 */
export function useAbuseSettingsForm(
  settings: SystemSettingView[] | undefined,
): UseAbuseSettingsFormReturn {
  const baseline = useMemo(() => buildAbuseSettingValues(settings ?? []), [settings]);
  const [values, setValues] = useState<AbuseSettingValues>(baseline);
  const [errors, setErrors] = useState<AbuseSettingErrors>({});

  useEffect(() => {
    setValues(baseline);
    setErrors({});
  }, [baseline]);

  const setValue = useCallback((key: AbuseSettingKey, value: string): void => {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  }, []);

  const validate = useCallback(() => {
    const found = validateAbuseSettings(values);
    setErrors(found);
    return Object.keys(found).length > 0 ? null : collectAbuseSettingChanges(baseline, values);
  }, [baseline, values]);

  return {
    values,
    errors,
    changes: collectAbuseSettingChanges(baseline, values),
    setValue,
    validate,
  };
}
