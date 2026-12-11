import { AlertTriangle } from 'lucide-react';
import type { ReactElement } from 'react';

import { WatchdogSignalsTable } from '@/components/admin/watchdog/watchdog-signals-table';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { Button } from '@/components/ui/button';
import {
  WATCHDOG_INSIGHTS_WINDOW_LABEL_KEYS,
  WATCHDOG_INSIGHTS_WINDOWS,
} from '@/constants/watchdog-explorer.constants';
import type { WatchdogSignalsPanelProps } from '@/types/watchdog-signals.types';
import { buildWatchdogSignalSections } from '@/utilities/watchdog-signals.utility';

/** Early signs of someone trying to get in, one table each. */
export function WatchdogSignalsPanel({ signals, t }: WatchdogSignalsPanelProps): ReactElement {
  const { data, error } = signals;
  let body: ReactElement;
  if (signals.isLoading) {
    body = <LoadingSpinner label={t('adminWatchdog.signals.loading')} />;
  } else if (data === null) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title={t(error === null ? 'adminWatchdog.signals.loadFailed' : error.messageKey)}
        description={
          error === null ? undefined : t('adminWatchdog.errors.detail', { detail: error.detail })
        }
        action={
          <Button variant="outline" onClick={signals.retry}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  } else {
    body = (
      <div className="grid grid-cols-1 gap-6">
        {buildWatchdogSignalSections(data, t).map((section) => (
          <WatchdogSignalsTable key={section.id} section={section} t={t} />
        ))}
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="watchdog-signals">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{t('adminWatchdog.signals.title')}</h2>
          <p className="text-muted-foreground text-sm">{t('adminWatchdog.signals.description')}</p>
        </div>
        <div
          className="flex flex-wrap items-center gap-1"
          role="group"
          aria-label={t('adminWatchdog.explorer.insights.windowLabel')}
        >
          {WATCHDOG_INSIGHTS_WINDOWS.map((window) => (
            <Button
              key={window}
              type="button"
              size="sm"
              className="touch:min-h-11"
              variant={window === signals.window ? 'default' : 'outline'}
              aria-pressed={window === signals.window}
              onClick={() => signals.setWindow(window)}
            >
              {t(WATCHDOG_INSIGHTS_WINDOW_LABEL_KEYS[window])}
            </Button>
          ))}
        </div>
      </div>
      {body}
    </div>
  );
}
