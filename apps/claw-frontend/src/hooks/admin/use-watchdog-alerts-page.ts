import { useState } from 'react';

import { Permission } from '@/enums';
import { WatchdogExportDataset } from '@/enums/watchdog-export-dataset.enum';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import { useWatchdogAlertAck } from '@/hooks/admin/use-watchdog-alert-ack';
import { useWatchdogListTable } from '@/hooks/admin/use-watchdog-list-table';
import { useWatchdogUrlParams } from '@/hooks/admin/use-watchdog-url-params';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useTranslation } from '@/lib/i18n';
import { searchWatchdogAlerts } from '@/repositories/admin/security-watchdog.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types/i18n.types';
import type { WatchdogAlertsView } from '@/types/watchdog-explorer.types';

/** Controller of `/admin/security/watchdog/alerts`. */
export function useWatchdogAlertsPage(): { t: TranslateFunction; alerts: WatchdogAlertsView } {
  const { t } = useTranslation();
  const { can } = usePermissions();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const table = useWatchdogListTable(useWatchdogUrlParams(), {
    kind: WatchdogTableKind.ALERTS,
    dataset: WatchdogExportDataset.ALERTS,
    queryKeyOf: queryKeys.watchdogAlerts.search,
    fetchPage: searchWatchdogAlerts,
  });
  const ack = useWatchdogAlertAck();
  return {
    t,
    alerts: {
      ...table,
      ...ack,
      expandedId,
      toggleExpanded: (id) => setExpandedId((current) => (current === id ? null : id)),
      canAcknowledge: can(Permission.ADMIN_SYSTEM_VIEW),
    },
  };
}
