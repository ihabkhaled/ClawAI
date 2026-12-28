import type { ReactElement } from 'react';

import { WatchdogDetailSection } from '@/components/admin/watchdog/watchdog-detail-section';
import type { WatchdogAlertTimelineProps } from '@/types/watchdog-attack.types';
import { formatDateTimeSafe } from '@/utilities';

/**
 * Everything the watchdog saw from the alert's source, oldest first. Every text was typed by the
 * attacker, so it is shown as plain text in a pre that wraps.
 */
export function WatchdogAlertTimeline({
  timeline,
  t,
}: WatchdogAlertTimelineProps): ReactElement | null {
  if (timeline === null || timeline === undefined || timeline.length === 0) {
    return null;
  }
  const oldestFirst = [...timeline].reverse();
  return (
    <WatchdogDetailSection title={t('adminWatchdog.attack.detail.timeline')}>
      <ol className="flex flex-col gap-2" data-testid="watchdog-alert-timeline">
        {oldestFirst.map((entry, index) => (
          <li key={`${entry.at}-${String(index)}`} className="flex flex-col gap-1">
            <p className="flex flex-wrap gap-2">
              <span className="text-muted-foreground">{formatDateTimeSafe(entry.at)}</span>
              <span className="font-semibold">{entry.domain}</span>
              <span>{entry.severity}</span>
            </p>
            <p className="break-all">{entry.summary}</p>
            {entry.line === null ? null : (
              <pre className="bg-background overflow-x-auto rounded p-1 break-all whitespace-pre-wrap">
                {entry.line}
              </pre>
            )}
          </li>
        ))}
      </ol>
    </WatchdogDetailSection>
  );
}
