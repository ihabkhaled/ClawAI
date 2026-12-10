import { AlertTriangle } from 'lucide-react';
import type { ReactElement } from 'react';

import { WatchdogDashboardAttackers } from '@/components/admin/watchdog/watchdog-dashboard-attackers';
import { WatchdogDashboardAttention } from '@/components/admin/watchdog/watchdog-dashboard-attention';
import { WatchdogDashboardFamiliesLazy } from '@/components/admin/watchdog/watchdog-dashboard-families.lazy';
import { WatchdogDashboardFunnel } from '@/components/admin/watchdog/watchdog-dashboard-funnel';
import { WatchdogDashboardGlossary } from '@/components/admin/watchdog/watchdog-dashboard-glossary';
import { WatchdogDashboardHealth } from '@/components/admin/watchdog/watchdog-dashboard-health';
import { WatchdogDashboardHeatmap } from '@/components/admin/watchdog/watchdog-dashboard-heatmap';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { Button } from '@/components/ui/button';
import {
  WATCHDOG_INSIGHTS_WINDOW_LABEL_KEYS,
  WATCHDOG_INSIGHTS_WINDOWS,
} from '@/constants/watchdog-explorer.constants';
import type { WatchdogDashboardPanelProps } from '@/types/watchdog-dashboard.types';

/** What needs a person first, then how the attacks went and whether the watchdog itself works. */
export function WatchdogDashboardPanel({
  dashboard,
  t,
}: WatchdogDashboardPanelProps): ReactElement {
  const { data, error } = dashboard;
  let body: ReactElement;
  if (dashboard.isLoading) {
    body = <LoadingSpinner label={t('adminWatchdog.dashboard.loading')} />;
  } else if (data === null) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title={t(error === null ? 'adminWatchdog.dashboard.loadFailed' : error.messageKey)}
        description={
          error === null ? undefined : t('adminWatchdog.errors.detail', { detail: error.detail })
        }
        action={
          <Button variant="outline" onClick={dashboard.retry}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  } else {
    body = (
      <div className="grid grid-cols-1 gap-6">
        <WatchdogDashboardAttention items={data.needsAttention} t={t} />
        <WatchdogDashboardFunnel funnel={data.funnel} t={t} />
        <WatchdogDashboardAttackers attackers={data.topAttackers} t={t} />
        <WatchdogDashboardFamiliesLazy families={data.families} t={t} />
        <WatchdogDashboardHeatmap hours={data.hourOfDay} t={t} />
        <WatchdogDashboardHealth ackTime={data.timeToAcknowledge} selfTest={data.selfTest} t={t} />
        <WatchdogDashboardGlossary t={t} />
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="watchdog-dashboard">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{t('adminWatchdog.dashboard.title')}</h2>
          <p className="text-muted-foreground text-sm">
            {t('adminWatchdog.dashboard.description')}
          </p>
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
              variant={window === dashboard.window ? 'default' : 'outline'}
              aria-pressed={window === dashboard.window}
              onClick={() => dashboard.setWindow(window)}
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
