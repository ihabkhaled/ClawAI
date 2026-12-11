import { useQuery } from '@tanstack/react-query';

import {
  WATCHDOG_INSIGHTS_POLL_MS,
  WATCHDOG_INSIGHTS_WINDOW_PARAM,
} from '@/constants/watchdog-explorer.constants';
import { useWatchdogUrlParams } from '@/hooks/admin/use-watchdog-url-params';
import { useTranslation } from '@/lib/i18n';
import { getWatchdogSignals } from '@/repositories/admin/watchdog-signals.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogSignalsPanelProps } from '@/types/watchdog-signals.types';
import { parseWatchdogInsightsWindow } from '@/utilities/watchdog-explorer-url.utility';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** Controller of `/admin/security/watchdog/signals`. A failed refresh shows the error, never old rows. */
export function useWatchdogSignalsPage(): WatchdogSignalsPanelProps {
  const { t } = useTranslation();
  const { params, update } = useWatchdogUrlParams();
  const window = parseWatchdogInsightsWindow(params);
  const result = useQuery({
    queryKey: queryKeys.watchdogSignals.window(window),
    queryFn: () => getWatchdogSignals(window),
    refetchInterval: WATCHDOG_INSIGHTS_POLL_MS,
  });
  return {
    t,
    signals: {
      window,
      setWindow: (next) => update((p) => p.set(WATCHDOG_INSIGHTS_WINDOW_PARAM, next)),
      data: result.isError ? null : (result.data ?? null),
      isLoading: result.isLoading,
      error: resolveWatchdogLoadError(result.error),
      retry: () => void result.refetch(),
    },
  };
}
