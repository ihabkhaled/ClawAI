import { useWatchdogInsights } from '@/hooks/admin/use-watchdog-insights';
import { useWatchdogUrlParams } from '@/hooks/admin/use-watchdog-url-params';
import { useTranslation } from '@/lib/i18n';
import type { WatchdogInsightsPanelProps } from '@/types/watchdog-explorer.types';

/** Controller of `/admin/security/watchdog/insights`. */
export function useWatchdogInsightsPage(): WatchdogInsightsPanelProps {
  const { t } = useTranslation();
  return { t, insights: useWatchdogInsights(useWatchdogUrlParams()) };
}
