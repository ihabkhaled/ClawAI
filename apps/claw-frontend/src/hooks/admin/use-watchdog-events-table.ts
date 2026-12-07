import { useState } from 'react';

import { WatchdogExportDataset } from '@/enums/watchdog-export-dataset.enum';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import { useWatchdogListTable } from '@/hooks/admin/use-watchdog-list-table';
import { listWatchdogEvents } from '@/repositories/admin/security-watchdog.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogEventsView, WatchdogUrlParams } from '@/types/watchdog-explorer.types';

/** The events explorer, one expanded row at a time. */
export function useWatchdogEventsTable(url: WatchdogUrlParams): WatchdogEventsView {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const view = useWatchdogListTable(url, {
    kind: WatchdogTableKind.EVENTS,
    dataset: WatchdogExportDataset.EVENTS,
    queryKeyOf: queryKeys.watchdogEvents.list,
    fetchPage: listWatchdogEvents,
  });
  return {
    ...view,
    expandedId,
    toggleExpanded: (id) => setExpandedId((current) => (current === id ? null : id)),
  };
}
