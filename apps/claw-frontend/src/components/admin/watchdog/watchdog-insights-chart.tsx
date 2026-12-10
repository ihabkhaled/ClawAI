import type { ReactElement } from 'react';

import {
  WATCHDOG_SEGMENT_CLASSES,
  WATCHDOG_SEVERITY_LABEL_KEYS,
} from '@/constants/watchdog-explorer.constants';
import { WatchdogExplorerSeverity } from '@/enums/watchdog-explorer-severity.enum';
import type { WatchdogInsightsChartProps } from '@/types/watchdog-explorer.types';
import { getWatchdogBucketText } from '@/utilities/watchdog-insights-chart.utility';

/**
 * A small CSS bar chart (no chart library in the app, and none is worth adding for one series). Heights are
 * percentages of the busiest bucket; the whole figure has a text alternative and every bucket is also listed
 * as text for a screen reader, so the chart is never the only carrier of the numbers.
 */
export function WatchdogInsightsChart({ data, t }: WatchdogInsightsChartProps): ReactElement {
  const max = Math.max(1, ...data.timeline.map((bucket) => bucket.count));
  return (
    <figure className="flex flex-col gap-2">
      <div
        role="img"
        aria-label={t('adminWatchdog.explorer.insights.chartLabel', {
          total: data.totals.events,
          buckets: data.timeline.length,
        })}
        className="border-border flex h-32 items-end gap-px rounded-md border p-2"
        data-testid="watchdog-insights-chart"
      >
        {data.timeline.map((bucket) => (
          <div
            key={bucket.bucketStart}
            className="flex h-full min-w-px flex-1 flex-col-reverse"
            title={getWatchdogBucketText(t, bucket)}
            data-testid="watchdog-insights-bar"
          >
            <div
              className="flex w-full flex-col-reverse"
              style={{ height: `${(bucket.count / max) * 100}%` }}
            >
              {bucket.bySeverity === undefined ? (
                <div className="bg-primary h-full w-full" />
              ) : (
                Object.values(WatchdogExplorerSeverity).map((severity) => {
                  const count = bucket.bySeverity?.[severity] ?? 0;
                  return count === 0 ? null : (
                    <div
                      key={severity}
                      className={WATCHDOG_SEGMENT_CLASSES[severity]}
                      style={{ height: `${(count / bucket.count) * 100}%` }}
                    />
                  );
                })
              )}
            </div>
          </div>
        ))}
      </div>
      <ul className="flex flex-wrap gap-3 text-xs" data-testid="watchdog-insights-legend">
        {Object.values(WatchdogExplorerSeverity).map((severity) => (
          <li key={severity} className="flex items-center gap-1">
            <span
              aria-hidden="true"
              className={`h-3 w-3 rounded-sm ${WATCHDOG_SEGMENT_CLASSES[severity]}`}
            />
            {t(WATCHDOG_SEVERITY_LABEL_KEYS[severity])}: {data.totals.bySeverity[severity]}
          </li>
        ))}
      </ul>
      <figcaption className="sr-only">
        <ul>
          {data.timeline.map((bucket) => (
            <li key={bucket.bucketStart}>{getWatchdogBucketText(t, bucket)}</li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}
