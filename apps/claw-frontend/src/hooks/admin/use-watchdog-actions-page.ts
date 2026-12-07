import { WatchdogExportDataset } from '@/enums/watchdog-export-dataset.enum';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import { useWatchdogListTable } from '@/hooks/admin/use-watchdog-list-table';
import { useWatchdogUrlParams } from '@/hooks/admin/use-watchdog-url-params';
import { useTranslation } from '@/lib/i18n';
import { searchWatchdogActions } from '@/repositories/admin/security-watchdog.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types/i18n.types';
import type { WatchdogActionsView } from '@/types/watchdog-explorer.types';

/** Controller of `/admin/security/watchdog/actions`: read-only; nothing here turns auto-action on. */
export function useWatchdogActionsPage(): { t: TranslateFunction; actions: WatchdogActionsView } {
  const { t } = useTranslation();
  const actions = useWatchdogListTable(useWatchdogUrlParams(), {
    kind: WatchdogTableKind.ACTIONS,
    dataset: WatchdogExportDataset.ACTIONS,
    queryKeyOf: queryKeys.watchdogActions.search,
    fetchPage: searchWatchdogActions,
  });
  return { t, actions };
}
