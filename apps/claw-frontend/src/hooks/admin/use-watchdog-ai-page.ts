import { useQuery } from '@tanstack/react-query';

import { WATCHDOG_AI_NO_PROVIDERS } from '@/constants/watchdog-response.constants';
import { Permission } from '@/enums';
import { useWatchdogAiModelPicker } from '@/hooks/admin/use-watchdog-ai-model-picker';
import { useWatchdogAiSettingsForm } from '@/hooks/admin/use-watchdog-ai-settings-form';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useTranslation } from '@/lib/i18n';
import { getWatchdogAi } from '@/repositories/admin/security-watchdog-response.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogAiPageController } from '@/types/watchdog-response.types';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** Controller of `/admin/security/watchdog/ai`. */
export function useWatchdogAiPage(): WatchdogAiPageController {
  const { t } = useTranslation();
  const { can } = usePermissions();
  const query = useQuery({
    queryKey: queryKeys.watchdogAi.overview(),
    queryFn: () => getWatchdogAi(),
  });
  const settingsForm = useWatchdogAiSettingsForm(query.data?.settings);
  const modelPicker = useWatchdogAiModelPicker(
    query.data?.providers ?? WATCHDOG_AI_NO_PROVIDERS,
    settingsForm.form,
  );
  return {
    modelPicker,
    t,
    canManage: can(Permission.ADMIN_SYSTEM_VIEW),
    overview: {
      data: query.data ?? null,
      isLoading: query.isLoading,
      isError: query.isError,
      error: resolveWatchdogLoadError(query.error),
      retry: () => void query.refetch(),
    },
    ...settingsForm,
  };
}
