import { useParams } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';

import { Permission } from '@/enums';
import { useRegistrySettings } from '@/hooks/admin/use-registry-settings';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useTranslation } from '@/lib/i18n';
import type { UseRegistrySettingsPageReturn } from '@/types/registry-settings-ui.types';
import type { RegistrySettingView } from '@/types/registry-settings.types';
import { registryScopeLabel } from '@/utilities/registry-settings-text.utility';
import { groupRegistrySettings, isValidRegistryScope } from '@/utilities/registry-settings.utility';

/**
 * Controller of /admin/settings/[scope]. Reading needs ADMIN_SYSTEM_VIEW (the route guard); the edit,
 * reset and history controls follow ADMIN_SETTINGS_MANAGE, so a viewer sees the values and the history
 * but no button that would be refused.
 */
export function useRegistrySettingsPage(): UseRegistrySettingsPageReturn {
  const { t, locale } = useTranslation();
  const { can } = usePermissions();
  const scope = useParams<{ scope: string }>().scope ?? '';
  const isScopeValid = isValidRegistryScope(scope);
  const settings = useRegistrySettings(scope, isScopeValid);
  const [editing, setEditing] = useState<RegistrySettingView | null>(null);
  const [resetting, setResetting] = useState<RegistrySettingView | null>(null);
  const [history, setHistory] = useState<RegistrySettingView | null>(null);
  const groups = useMemo(() => groupRegistrySettings(settings.items), [settings.items]);
  const closeDialogs = useCallback((): void => {
    setEditing(null);
    setResetting(null);
    setHistory(null);
  }, []);

  return {
    t,
    scope,
    scopeLabel: registryScopeLabel(scope, locale),
    isScopeValid,
    isLoading: isScopeValid && settings.isLoading,
    isError: settings.isError,
    retry: settings.refetch,
    groups,
    canManage: can(Permission.ADMIN_SETTINGS_MANAGE),
    editing,
    resetting,
    history,
    openEdit: setEditing,
    openReset: setResetting,
    openHistory: setHistory,
    closeDialogs,
  };
}
