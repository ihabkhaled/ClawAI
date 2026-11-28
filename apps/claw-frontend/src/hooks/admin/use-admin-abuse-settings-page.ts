import { useCallback, useMemo } from 'react';

import { Permission } from '@/enums';
import { useAbuseSettingsForm } from '@/hooks/admin/use-abuse-settings-form';
import { useSaveAbuseSettings } from '@/hooks/admin/use-save-abuse-settings';
import { useSystemSettings } from '@/hooks/admin/use-system-settings';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useTranslation } from '@/lib/i18n';
import type { UseAdminAbuseSettingsPageReturn } from '@/types/admin-abuse.types';
import { showToast } from '@/utilities';
import { groupAbuseSettingFields } from '@/utilities/admin-abuse-settings.utility';

/**
 * Controller of /admin/security/abuse. Reading needs ADMIN_SYSTEM_VIEW (the route guard); saving
 * needs ADMIN_CREDIT_MANAGE, the permission `PUT /admin/settings/:key` enforces, so a viewer is
 * shown a read-only form rather than a button that 403s. Same gates as Sign-up protection.
 */
export function useAdminAbuseSettingsPage(): UseAdminAbuseSettingsPageReturn {
  const { t } = useTranslation();
  const { can } = usePermissions();
  const { settings, isLoading, isError, refetch } = useSystemSettings();
  const form = useAbuseSettingsForm(settings);
  const { save: saveChanges, isSaving } = useSaveAbuseSettings();
  const { validate } = form;
  const groups = useMemo(() => groupAbuseSettingFields(), []);

  const save = useCallback((): void => {
    const changes = validate();
    if (changes === null) {
      showToast.error({ title: t('adminSecurity.invalid') });
      return;
    }
    if (changes.length > 0) {
      saveChanges(changes);
    }
  }, [saveChanges, t, validate]);

  return {
    t,
    isLoading,
    isError,
    retry: refetch,
    canEdit: can(Permission.ADMIN_CREDIT_MANAGE),
    groups,
    values: form.values,
    errors: form.errors,
    hasChanges: form.changes.length > 0,
    isSaving,
    setValue: form.setValue,
    save,
  };
}
