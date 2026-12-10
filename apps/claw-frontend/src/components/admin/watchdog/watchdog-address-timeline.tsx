import type { ReactElement } from 'react';

import { WatchdogTimelineRow } from '@/components/admin/watchdog/watchdog-timeline-row';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { Button } from '@/components/ui/button';
import type { WatchdogAddressTimelineProps } from '@/types/watchdog-timeline.types';

/** Requests, alerts, bans and sign-ins of one address, newest first. */
export function WatchdogAddressTimeline({
  timeline,
  t,
}: WatchdogAddressTimelineProps): ReactElement {
  const { entries, isLoading, isError, error, hasOlder, isLoadingOlder } = timeline;
  return (
    <section
      aria-labelledby="watchdog-timeline-title"
      className="bg-card border-border flex min-w-0 flex-col gap-2 rounded-lg border p-3 text-sm"
    >
      <h3 id="watchdog-timeline-title" className="text-sm font-semibold">
        {t('adminWatchdog.address.timeline.title')}
      </h3>
      <p className="text-muted-foreground">{t('adminWatchdog.address.timeline.note')}</p>
      {isLoading ? <LoadingSpinner label={t('adminWatchdog.address.timeline.loading')} /> : null}
      {entries.length === 0 ? null : (
        <ol className="flex min-w-0 flex-col gap-2">
          {entries.map((entry) => (
            <WatchdogTimelineRow key={entry.id} entry={entry} t={t} />
          ))}
        </ol>
      )}
      {!isLoading && !isError && !hasOlder && entries.length === 0 ? (
        <p className="text-muted-foreground">{t('adminWatchdog.address.timeline.empty')}</p>
      ) : null}
      {isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <p>{error === null ? t('adminWatchdog.address.timeline.failed') : t(error.messageKey)}</p>
          <Button type="button" variant="outline" onClick={timeline.retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      {hasOlder && !isError ? (
        <Button
          type="button"
          variant="outline"
          className="touch:min-h-11 self-start"
          disabled={isLoadingOlder}
          onClick={timeline.showOlder}
        >
          {isLoadingOlder
            ? t('adminWatchdog.address.timeline.loadingOlder')
            : t('adminWatchdog.address.timeline.older')}
        </Button>
      ) : null}
    </section>
  );
}
