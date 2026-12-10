import type { ReactElement } from 'react';

import { WatchdogQueryStateNotice } from '@/components/admin/watchdog/watchdog-query-state';
import type { WatchdogFalsePositivesProps } from '@/types/watchdog-triage.types';
import { formatDateTimeSafe } from '@/utilities';
import { getWatchdogKindTitle } from '@/utilities/watchdog-kind-title.utility';

/** Which detector and pattern operators keep marking as wrong, and how often. */
export function WatchdogFalsePositives({ report, t }: WatchdogFalsePositivesProps): ReactElement {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{t('adminWatchdog.triage.falsePositives.title')}</h2>
      <p className="text-muted-foreground text-sm">
        {t('adminWatchdog.triage.falsePositives.description')}
      </p>
      <WatchdogQueryStateNotice
        state={report}
        loadingLabel={t('adminWatchdog.triage.falsePositives.loading')}
        failedLabel={t('adminWatchdog.triage.falsePositives.loadFailed')}
        t={t}
      />
      {!report.isLoading && !report.isError && report.items.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {t('adminWatchdog.triage.falsePositives.empty')}
        </p>
      ) : null}
      <ul className="flex flex-col gap-2">
        {report.items.map((item) => (
          <li
            key={`${item.kind}|${item.pattern ?? ''}`}
            className="border-border bg-card flex min-w-0 flex-col gap-1 rounded-lg border p-3 text-sm"
            data-testid="watchdog-false-positive-row"
          >
            <span dir="ltr" className="self-start font-medium [overflow-wrap:anywhere]">
              {getWatchdogKindTitle(t, item.kind)}
            </span>
            <span className="[overflow-wrap:anywhere]">
              {item.pattern ?? t('adminWatchdog.triage.falsePositives.noPattern')}
            </span>
            <span className="text-muted-foreground">
              {t('adminWatchdog.triage.falsePositives.summary', {
                count: item.count,
                time: formatDateTimeSafe(item.lastAt),
              })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
