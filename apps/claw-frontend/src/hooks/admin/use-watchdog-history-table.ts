import { WatchdogExportDataset } from '@/enums/watchdog-export-dataset.enum';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import { useWatchdogListTable } from '@/hooks/admin/use-watchdog-list-table';
import { listWatchdogHeartbeatHistory } from '@/repositories/admin/security-watchdog.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  WatchdogHistoryItem,
  WatchdogTableView,
  WatchdogUrlParams,
} from '@/types/watchdog-explorer.types';

/** The heartbeat history; not fetched while the history tab is closed. */
export function useWatchdogHistoryTable(
  url: WatchdogUrlParams,
  enabled = true,
): WatchdogTableView<WatchdogHistoryItem> {
  return useWatchdogListTable(url, {
    kind: WatchdogTableKind.HISTORY,
    dataset: WatchdogExportDataset.HISTORY,
    queryKeyOf: queryKeys.watchdogHeartbeatHistory.list,
    fetchPage: listWatchdogHeartbeatHistory,
    enabled,
  });
}
