import type { WatchdogInsightsWindow } from '../../enums/watchdog-insights-window.enum';
import { apiClient } from '../../services/shared/api-client';
import type { WatchdogSignalsData } from '../../types/watchdog-signals.types';
import { buildWatchdogQueryString } from '../../utilities/watchdog-explorer-query.utility';
import { normaliseWatchdogSignals } from '../../utilities/watchdog-signals.utility';

/** `GET /admin/watchdog/signals?window=` — decoys, accounts, sessions, leaks, limits, bots, outbound. */
export async function getWatchdogSignals(
  window: WatchdogInsightsWindow,
): Promise<WatchdogSignalsData> {
  const response = await apiClient.get<unknown>(
    `/admin/watchdog/signals?${buildWatchdogQueryString({ window })}`,
  );
  return normaliseWatchdogSignals(response.data);
}
