import { AlertTriangle } from 'lucide-react';
import type { ReactElement } from 'react';

import { WatchdogCurrentHeartbeatsTable } from '@/components/admin/watchdog/watchdog-current-heartbeats-table';
import { WatchdogHistoryTable } from '@/components/admin/watchdog/watchdog-history-table';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { WatchdogHeartbeatView } from '@/enums/watchdog-heartbeat-view.enum';
import type { WatchdogHeartbeatsSectionProps } from '@/types/watchdog-explorer.types';

/** Current state per watcher and, on the second tab, the searchable history. */
export function WatchdogHeartbeatsSection({
  heartbeats,
  view,
  history,
  t,
}: WatchdogHeartbeatsSectionProps): ReactElement {
  let current: ReactElement;
  if (heartbeats.isLoading) {
    current = <LoadingSpinner label={t('adminWatchdog.heartbeats.loading')} />;
  } else if (heartbeats.isError) {
    current = (
      <EmptyState
        icon={AlertTriangle}
        title={
          heartbeats.error === null
            ? t('adminWatchdog.heartbeats.loadFailed')
            : t(heartbeats.error.messageKey)
        }
        description={
          heartbeats.error === null
            ? undefined
            : t('adminWatchdog.errors.detail', { detail: heartbeats.error.detail })
        }
        action={
          <Button variant="outline" onClick={heartbeats.retry}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  } else {
    current = <WatchdogCurrentHeartbeatsTable rows={heartbeats.rows} t={t} />;
  }
  return (
    <Tabs
      value={view.view}
      onValueChange={(next) =>
        view.setView(
          next === WatchdogHeartbeatView.HISTORY
            ? WatchdogHeartbeatView.HISTORY
            : WatchdogHeartbeatView.CURRENT,
        )
      }
    >
      <TabsList aria-label={t('adminWatchdog.explorer.tabs.views')}>
        <TabsTrigger value={WatchdogHeartbeatView.CURRENT}>
          {t('adminWatchdog.explorer.tabs.current')}
        </TabsTrigger>
        <TabsTrigger value={WatchdogHeartbeatView.HISTORY}>
          {t('adminWatchdog.explorer.tabs.history')}
        </TabsTrigger>
      </TabsList>
      <TabsContent value={WatchdogHeartbeatView.CURRENT}>{current}</TabsContent>
      <TabsContent value={WatchdogHeartbeatView.HISTORY}>
        <WatchdogHistoryTable view={history} t={t} />
      </TabsContent>
    </Tabs>
  );
}
