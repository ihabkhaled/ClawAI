import type { ReactElement } from 'react';

import { WatchdogAlertRow } from '@/components/admin/watchdog/watchdog-alert-row';
import { WatchdogBulkAckBar } from '@/components/admin/watchdog/watchdog-bulk-ack-bar';
import { WatchdogTableSection } from '@/components/admin/watchdog/watchdog-table-section';
import { WATCHDOG_LIST_CLASSES } from '@/constants/watchdog-explorer.constants';
import type { WatchdogAlertsListProps } from '@/types/watchdog-explorer.types';

/** The searchable alert list. An empty list never claims "all clear": watcher health is on the overview. */
export function WatchdogAlertsList({ view, t }: WatchdogAlertsListProps): ReactElement {
  return (
    <WatchdogTableSection
      title={t('adminWatchdog.sections.alerts')}
      description={t('adminWatchdog.pages.alerts.description')}
      loadingLabel={t('adminWatchdog.alerts.loading')}
      failedTitle={t('adminWatchdog.alerts.loadFailed')}
      emptyTitle={t('adminWatchdog.alerts.empty')}
      emptyDescription={t('adminWatchdog.pages.alerts.emptyCheckOverview')}
      view={view}
      t={t}
    >
      <WatchdogBulkAckBar bulk={view.bulk} disabled={!view.canAcknowledge} t={t} />
      <ul className={WATCHDOG_LIST_CLASSES}>
        {view.rows.map((alert) => (
          <WatchdogAlertRow
            key={alert.id}
            alert={alert}
            onAcknowledge={view.onAcknowledge}
            isAcknowledging={view.acknowledgingId === alert.id}
            disabled={!view.canAcknowledge}
            isExpanded={view.expandedId === alert.id}
            onToggle={view.toggleExpanded}
            detail={view.detail}
            selection={{
              isSelected: view.bulk.selectedIds.includes(alert.id),
              onToggle: view.bulk.toggle,
            }}
            t={t}
          />
        ))}
      </ul>
    </WatchdogTableSection>
  );
}
