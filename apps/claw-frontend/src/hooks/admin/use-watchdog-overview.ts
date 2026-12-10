import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect } from 'react';

import { WATCHDOG_POLL_MS } from '@/constants/admin-watchdog.constants';
import {
  WATCHDOG_INSIGHTS_POLL_MS,
  WATCHDOG_REPORT_WINDOW_PARAM,
  WATCHDOG_VERDICT_ORDER,
} from '@/constants/watchdog-explorer.constants';
import { WatchdogAcknowledgedFilter } from '@/enums/watchdog-acknowledged-filter.enum';
import { WatchdogExportDataset } from '@/enums/watchdog-export-dataset.enum';
import { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import { WatchdogInsightsWindow } from '@/enums/watchdog-insights-window.enum';
import { useAdminWatchdogHeartbeats } from '@/hooks/admin/use-admin-watchdog-heartbeats';
import { useWatchdogExport } from '@/hooks/admin/use-watchdog-export';
import { useWatchdogUrlParams } from '@/hooks/admin/use-watchdog-url-params';
import { useTranslation } from '@/lib/i18n';
import {
  listWatchdogEvents,
  searchWatchdogAlerts,
} from '@/repositories/admin/security-watchdog.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogOverviewController } from '@/types/watchdog-explorer.types';
import { buildWatchdogOutcomeTiles } from '@/utilities/watchdog-attack-outcome.utility';
import {
  buildWatchdogEventsLink,
  getWatchdogWindowStart,
  parseWatchdogReportWindow,
  resolveWatchdogLegacyTarget,
} from '@/utilities/watchdog-explorer-url.utility';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/**
 * Controller of `/admin/security/watchdog`: only the summary numbers (one row per list is asked for; the
 * facets and totals carry the counts), the incident report, and the hand-over of old one-page links.
 */
export function useWatchdogOverview(): WatchdogOverviewController {
  const { t } = useTranslation();
  const router = useRouter();
  const { params, update } = useWatchdogUrlParams();
  const legacyTarget = resolveWatchdogLegacyTarget(params);
  const isRedirecting = legacyTarget !== null;

  useEffect(() => {
    if (legacyTarget !== null) {
      router.replace(legacyTarget);
    }
  }, [legacyTarget, router]);

  const alerts = useQuery({
    queryKey: queryKeys.watchdogAlerts.openCount(),
    queryFn: () =>
      searchWatchdogAlerts({
        acknowledged: WatchdogAcknowledgedFilter.OPEN,
        page: 1,
        pageSize: 1,
      }),
    refetchInterval: WATCHDOG_POLL_MS,
    enabled: !isRedirecting,
  });
  const events = useQuery({
    queryKey: queryKeys.watchdogEvents.verdictCounts(),
    queryFn: async () => {
      const since = getWatchdogWindowStart(WatchdogInsightsWindow.HOURS_24);
      const page = await listWatchdogEvents({ from: since, page: 1, pageSize: 1 });
      return {
        since,
        facet: page.facets[WatchdogFilterField.VERDICT] ?? [],
        outcomeFacet: page.facets[WatchdogFilterField.OUTCOME] ?? [],
      };
    },
    refetchInterval: WATCHDOG_INSIGHTS_POLL_MS,
    enabled: !isRedirecting,
  });

  const reportWindow = parseWatchdogReportWindow(params);
  const report = useWatchdogExport({
    dataset: WatchdogExportDataset.REPORT,
    getFilters: () => ({
      from: getWatchdogWindowStart(reportWindow),
      to: new Date().toISOString(),
    }),
  });
  const setWindow = useCallback(
    (next: WatchdogInsightsWindow) => update((p) => p.set(WATCHDOG_REPORT_WINDOW_PARAM, next)),
    [update],
  );

  const counted = events.data;
  return {
    t,
    isRedirecting,
    heartbeats: useAdminWatchdogHeartbeats(),
    openAlerts: {
      count: alerts.data?.total ?? null,
      isError: alerts.isError,
      retry: () => void alerts.refetch(),
    },
    verdicts: {
      items:
        counted === undefined
          ? []
          : WATCHDOG_VERDICT_ORDER.map((verdict) => ({
              verdict,
              count: counted.facet.find((entry) => entry.value === verdict)?.count ?? 0,
              href: buildWatchdogEventsLink(WatchdogFilterField.VERDICT, verdict, counted.since),
            })),
      isLoading: events.isLoading,
      isError: events.isError,
      error: resolveWatchdogLoadError(events.error),
      retry: () => void events.refetch(),
    },
    outcomes: {
      items:
        counted === undefined ? [] : buildWatchdogOutcomeTiles(counted.outcomeFacet, counted.since),
      isLoading: events.isLoading,
      isError: events.isError,
    },
    report: { ...report, window: reportWindow, setWindow },
  };
}
