import type { WatchdogInsightsWindow } from '../../enums/watchdog-insights-window.enum';
import { apiClient } from '../../services/shared/api-client';
import type { WatchdogDashboardData } from '../../types/watchdog-dashboard.types';
import { normaliseWatchdogDashboard } from '../../utilities/watchdog-dashboard.utility';
import { buildWatchdogQueryString } from '../../utilities/watchdog-explorer-query.utility';

/** `GET /admin/watchdog/dashboard?window=` — what needs attention and how the attacks went. */
export async function getWatchdogDashboard(
  window: WatchdogInsightsWindow,
): Promise<WatchdogDashboardData> {
  const response = await apiClient.get<unknown>(
    `/admin/watchdog/dashboard?${buildWatchdogQueryString({ window })}`,
  );
  return normaliseWatchdogDashboard(response.data);
}
