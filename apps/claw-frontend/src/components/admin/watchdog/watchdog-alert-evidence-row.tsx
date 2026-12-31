import type { ReactElement } from 'react';

import type { WatchdogEvidenceRowProps } from '@/types/watchdog-attack.types';
import { formatDateTimeSafe } from '@/utilities';
import {
  getWatchdogEvidenceMatchKey,
  getWatchdogLogRowFields,
} from '@/utilities/watchdog-alert-evidence.utility';

/** One saved log line. Values are left-to-right technical text, also on a right-to-left page. */
export function WatchdogAlertEvidenceRow({ row, t }: WatchdogEvidenceRowProps): ReactElement {
  return (
    <li className="bg-background flex min-w-0 flex-col gap-1 rounded p-2">
      <p className="flex flex-wrap gap-2">
        <span className="text-muted-foreground">{formatDateTimeSafe(row.time)}</span>
        <span className="font-semibold">{row.level}</span>
        {row.match === null ? null : <span>{t(getWatchdogEvidenceMatchKey(row.match))}</span>}
      </p>
      <dl className="grid grid-cols-1 gap-1">
        {getWatchdogLogRowFields(t, row).map(({ label, value }) => (
          <div key={label} className="flex min-w-0 flex-wrap gap-x-2">
            <dt className="text-muted-foreground">{label}</dt>
            <dd dir="ltr" className="max-w-full min-w-0 font-mono break-all whitespace-pre-wrap">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </li>
  );
}
