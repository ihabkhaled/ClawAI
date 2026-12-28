import type { ReactElement } from 'react';

import { WatchdogOutcomePill } from '@/components/admin/watchdog/watchdog-outcome-pill';
import { Badge } from '@/components/ui/badge';
import type { WatchdogTimelineRowProps } from '@/types/watchdog-timeline.types';
import { formatDateTimeSafe } from '@/utilities';
import { getWatchdogKindTitle } from '@/utilities/watchdog-kind-title.utility';
import { getWatchdogTimelineTypeLabel } from '@/utilities/watchdog-timeline.utility';

/** One line of the timeline. The summary can quote the attacker: plain text only. */
export function WatchdogTimelineRow({ entry, t }: WatchdogTimelineRowProps): ReactElement {
  return (
    <li
      className="border-border flex min-w-0 flex-col gap-1 border-b pb-2"
      data-testid="watchdog-timeline-entry"
      data-type={entry.type}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <time dateTime={entry.at} className="text-muted-foreground">
          {formatDateTimeSafe(entry.at)}
        </time>
        <Badge variant="outline">{getWatchdogTimelineTypeLabel(t, entry.type)}</Badge>
        {entry.kind === null ? null : (
          <span className="min-w-0 break-words">{getWatchdogKindTitle(t, entry.kind)}</span>
        )}
        <WatchdogOutcomePill outcome={entry.outcome} kind={entry.kind} t={t} />
      </div>
      <p dir="auto" className="min-w-0 break-all">
        {entry.summary}
      </p>
    </li>
  );
}
