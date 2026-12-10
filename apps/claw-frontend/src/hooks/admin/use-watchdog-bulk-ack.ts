import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { WATCHDOG_BULK_ACK_MAX_IDS } from '@/constants/watchdog-triage.constants';
import { useTranslation } from '@/lib/i18n';
import { bulkAcknowledgeWatchdogAlerts } from '@/repositories/admin/security-watchdog-triage.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogAlert } from '@/types/security-watchdog.types';
import type { WatchdogBulkAckController } from '@/types/watchdog-triage.types';
import { showToast } from '@/utilities';

/** Selection over the open alerts on screen: a row that left the page is never acknowledged unseen. */
export function useWatchdogBulkAck(rows: readonly WatchdogAlert[]): WatchdogBulkAckController {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const selectable = rows
    .filter((row) => !row.acknowledgedAt)
    .map((row) => row.id)
    .slice(0, WATCHDOG_BULK_ACK_MAX_IDS);
  const selectedIds = selectable.filter((id) => picked.has(id));
  const allSelected = selectable.length > 0 && selectedIds.length === selectable.length;
  const mutation = useMutation({
    mutationFn: (ids: readonly string[]) => bulkAcknowledgeWatchdogAlerts(ids),
    onSuccess: ({ acknowledged }) => {
      setPicked(new Set());
      showToast.success({ title: t('adminWatchdog.triage.bulk.done', { count: acknowledged }) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogAlerts.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchdogDashboard.all });
    },
    onError: (error: Error) => {
      showToast.apiError(error, t('adminWatchdog.triage.bulk.failed'));
    },
  });
  return {
    selectedIds,
    selectableCount: selectable.length,
    allSelected,
    isPending: mutation.isPending,
    toggle: (id) =>
      setPicked((current) => {
        const next = new Set(current);
        if (!next.delete(id)) {
          next.add(id);
        }
        return next;
      }),
    toggleAll: () => setPicked(new Set(allSelected ? [] : selectable)),
    clear: () => setPicked(new Set()),
    acknowledgeSelected: () => {
      if (selectedIds.length > 0) {
        mutation.mutate(selectedIds);
      }
    },
  };
}
