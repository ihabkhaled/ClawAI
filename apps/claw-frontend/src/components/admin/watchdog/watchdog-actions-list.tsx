import type { ReactElement } from 'react';

import { WatchdogActionRow } from '@/components/admin/watchdog/watchdog-action-row';
import { WatchdogTableSection } from '@/components/admin/watchdog/watchdog-table-section';
import { WATCHDOG_LIST_CLASSES } from '@/constants/watchdog-explorer.constants';
import type { WatchdogActionsListProps } from '@/types/watchdog-explorer.types';

export function WatchdogActionsList({ view, t }: WatchdogActionsListProps): ReactElement {
  return (
    <WatchdogTableSection
      title={t('adminWatchdog.sections.actions')}
      description={t('adminWatchdog.pages.actions.description')}
      loadingLabel={t('adminWatchdog.actions.loading')}
      failedTitle={t('adminWatchdog.actions.loadFailed')}
      emptyTitle={t('adminWatchdog.actions.empty')}
      emptyDescription={t('adminWatchdog.actions.emptyDescription')}
      view={view}
      t={t}
    >
      <ul className={WATCHDOG_LIST_CLASSES}>
        {view.rows.map((action) => (
          <WatchdogActionRow key={action.id} action={action} t={t} />
        ))}
      </ul>
    </WatchdogTableSection>
  );
}
