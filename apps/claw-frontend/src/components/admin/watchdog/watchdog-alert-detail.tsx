import type { ReactElement } from 'react';

import type { WatchdogAlertDetailProps } from '@/types/security-watchdog.types';
import { getWatchdogAlertDetails } from '@/utilities/watchdog-alert-detail.utility';

/** The expanded part of an alert; every value is shown as plain text. */
export function WatchdogAlertDetail({ alert, id, t }: WatchdogAlertDetailProps): ReactElement {
  return (
    <dl
      id={id}
      className="bg-muted grid grid-cols-1 gap-x-4 gap-y-1 rounded-md p-2 text-xs sm:grid-cols-2"
      data-testid="watchdog-alert-detail"
    >
      {getWatchdogAlertDetails(t, alert).map(({ label, value }) => (
        <div key={label} className="flex min-w-0 flex-wrap gap-x-2">
          <dt className="text-muted-foreground">{label}</dt>
          <dd dir="auto" className="min-w-0 break-all">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
