import type { ReactElement } from 'react';

import { WatchdogExportControls } from '@/components/admin/watchdog/watchdog-export-controls';
import { Button } from '@/components/ui/button';
import {
  WATCHDOG_INSIGHTS_WINDOW_LABEL_KEYS,
  WATCHDOG_INSIGHTS_WINDOWS,
  WATCHDOG_REPORT_EXPORT_FORMATS,
} from '@/constants/watchdog-explorer.constants';
import type { WatchdogOverviewSectionProps } from '@/types/watchdog-explorer.types';

/** The incident report download: pick a window, then Markdown or JSON. */
export function WatchdogOverviewReport({
  overview,
  t,
}: WatchdogOverviewSectionProps): ReactElement {
  const { report } = overview;
  return (
    <section className="flex flex-col gap-3" aria-labelledby="watchdog-overview-report">
      <div>
        <h2 id="watchdog-overview-report" className="text-lg font-semibold">
          {t('adminWatchdog.pages.overview.reportTitle')}
        </h2>
        <p className="text-muted-foreground text-sm">
          {t('adminWatchdog.pages.overview.reportDescription')}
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
            variant={window === report.window ? 'default' : 'outline'}
            aria-pressed={window === report.window}
            onClick={() => report.setWindow(window)}
            className="touch:min-h-11"
          >
            {t(WATCHDOG_INSIGHTS_WINDOW_LABEL_KEYS[window])}
          </Button>
        ))}
      </div>
      <WatchdogExportControls exporter={report} formats={WATCHDOG_REPORT_EXPORT_FORMATS} t={t} />
    </section>
  );
}
