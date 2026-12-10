import { useWatchdogDashboard } from '@/hooks/admin/use-watchdog-dashboard';
import { useWatchdogUrlParams } from '@/hooks/admin/use-watchdog-url-params';
import { useTranslation } from '@/lib/i18n';
import type { WatchdogDashboardPanelProps } from '@/types/watchdog-dashboard.types';

/** Controller of `/admin/security/watchdog/dashboard`. */
export function useWatchdogDashboardPage(): WatchdogDashboardPanelProps {
  const { t } = useTranslation();
  return { t, dashboard: useWatchdogDashboard(useWatchdogUrlParams()) };
}
