import { AlertTriangle } from 'lucide-react';
import type { ReactElement } from 'react';

import { WatchdogInsightsChartLazy } from '@/components/admin/watchdog/watchdog-insights-chart.lazy';
import { WatchdogSeverityPill } from '@/components/admin/watchdog/watchdog-severity-pill';
import { WatchdogTopList } from '@/components/admin/watchdog/watchdog-top-list';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  WATCHDOG_INSIGHTS_WINDOW_LABEL_KEYS,
  WATCHDOG_INSIGHTS_WINDOWS,
  WATCHDOG_SEVERITY_ORDER,
} from '@/constants/watchdog-explorer.constants';
import { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import type { WatchdogInsightsPanelProps } from '@/types/watchdog-explorer.types';
import { formatDateTimeSafe } from '@/utilities';

/** Totals by severity, the timeline, top sources/kinds/domains and the unusual buckets for one window. */
export function WatchdogInsightsPanel({ insights, t }: WatchdogInsightsPanelProps): ReactElement {
  const { data } = insights;
  let body: ReactElement;
  if (insights.isLoading) {
    body = <LoadingSpinner label={t('adminWatchdog.explorer.insights.loading')} />;
  } else if (insights.isError || data === null) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title={
          insights.error === null
            ? t('adminWatchdog.explorer.insights.loadFailed')
            : t(insights.error.messageKey)
        }
        description={
          insights.error === null
            ? undefined
            : t('adminWatchdog.errors.detail', { detail: insights.error.detail })
        }
        action={
          <Button variant="outline" onClick={insights.retry}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  } else {
    body = (
      <div className="flex flex-col gap-4">
        <ul
          className="flex flex-wrap items-center gap-2"
          aria-label={t('adminWatchdog.explorer.insights.events')}
        >
          <li className="text-sm font-semibold" data-testid="watchdog-insights-total">
            {t('adminWatchdog.explorer.insights.totalEvents', { count: data.totals.events })}
          </li>
          {WATCHDOG_SEVERITY_ORDER.map((severity) => (
            <li key={severity} className="flex items-center gap-1 text-sm">
              <WatchdogSeverityPill severity={severity} t={t} />
              <span className="tabular-nums">{data.totals.bySeverity[severity] ?? 0}</span>
            </li>
          ))}
        </ul>
        <div>
          <h3 className="mb-1 text-sm font-semibold">
            {t('adminWatchdog.explorer.insights.timeline')}
          </h3>
          {data.timeline.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {t('adminWatchdog.explorer.insights.noData')}
            </p>
          ) : (
            <WatchdogInsightsChartLazy data={data} t={t} />
          )}
        </div>
        <div>
          <h3 className="mb-1 text-sm font-semibold">
            {t('adminWatchdog.explorer.insights.anomalies')}
          </h3>
          {data.anomalies.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {t('adminWatchdog.explorer.insights.noAnomalies')}
            </p>
          ) : (
            <ul className="flex flex-col gap-1" data-testid="watchdog-insights-anomalies">
              {data.anomalies.map((anomaly) => (
                <li key={anomaly.bucketStart}>
                  <Badge variant="warning" className="whitespace-normal">
                    {t('adminWatchdog.explorer.insights.anomaly', {
                      time: formatDateTimeSafe(anomaly.bucketStart),
                      count: anomaly.count,
                      expected: Math.round(anomaly.expected),
                    })}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <WatchdogTopList
            title={t('adminWatchdog.explorer.insights.topSources')}
            field={WatchdogFilterField.SOURCE}
            items={data.topSources}
            onPick={insights.applyFilter}
            t={t}
          />
          <WatchdogTopList
            title={t('adminWatchdog.explorer.insights.topKinds')}
            field={WatchdogFilterField.KIND}
            items={data.topKinds}
            onPick={insights.applyFilter}
            t={t}
          />
          <WatchdogTopList
            title={t('adminWatchdog.explorer.insights.topDomains')}
            field={WatchdogFilterField.DOMAIN}
            items={data.topDomains}
            onPick={insights.applyFilter}
            t={t}
          />
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3" data-testid="watchdog-insights">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{t('adminWatchdog.explorer.insights.title')}</h2>
          <p className="text-muted-foreground text-sm">
            {t('adminWatchdog.explorer.insights.description')}
          </p>
        </div>
        <div
          className="flex items-center gap-1"
          role="group"
          aria-label={t('adminWatchdog.explorer.insights.windowLabel')}
        >
          {WATCHDOG_INSIGHTS_WINDOWS.map((window) => (
            <Button
              key={window}
              type="button"
              size="sm"
              variant={window === insights.window ? 'default' : 'outline'}
              aria-pressed={window === insights.window}
              onClick={() => insights.setWindow(window)}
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
