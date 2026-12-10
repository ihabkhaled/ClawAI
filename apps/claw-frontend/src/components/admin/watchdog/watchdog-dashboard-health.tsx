import type { ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import {
  WATCHDOG_SELF_TEST_LABEL_KEYS,
  WATCHDOG_SELF_TEST_VARIANTS,
} from '@/constants/watchdog-dashboard.constants';
import type { WatchdogDashboardHealthProps } from '@/types/watchdog-dashboard.types';
import { formatDateTimeSafe } from '@/utilities';
import { getWatchdogSelfTestStatus } from '@/utilities/watchdog-dashboard.utility';

/** How fast people react, and whether the watchdog's own test still passes. */
export function WatchdogDashboardHealth({
  ackTime,
  selfTest,
  t,
}: WatchdogDashboardHealthProps): ReactElement {
  const status = getWatchdogSelfTestStatus(selfTest);
  const ackTitle = t('adminWatchdog.dashboard.ack.title');
  const testTitle = t('adminWatchdog.dashboard.selfTest.title');
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <section aria-label={ackTitle} className="border-border min-w-0 rounded-md border p-3">
        <h3 className="text-base font-semibold">{ackTitle}</h3>
        <p className="text-muted-foreground text-sm">
          {t('adminWatchdog.dashboard.ack.description')}
        </p>
        <p className="mt-2 text-sm font-medium">
          {ackTime.medianMinutes === null
            ? t('adminWatchdog.dashboard.ack.none')
            : t('adminWatchdog.dashboard.ack.median', {
                minutes: Math.round(ackTime.medianMinutes),
              })}
        </p>
        <p className="text-muted-foreground text-sm">
          {t('adminWatchdog.dashboard.ack.count', { count: ackTime.count })}
        </p>
      </section>
      <section
        aria-label={testTitle}
        className="border-border min-w-0 rounded-md border p-3"
        data-testid="watchdog-dashboard-self-test"
      >
        <h3 className="text-base font-semibold">{testTitle}</h3>
        <p className="text-muted-foreground mb-2 text-sm">
          {t('adminWatchdog.dashboard.help.selfTest')}
        </p>
        <Badge variant={WATCHDOG_SELF_TEST_VARIANTS[status]}>
          {t(WATCHDOG_SELF_TEST_LABEL_KEYS[status])}
        </Badge>
        <ul className="text-muted-foreground mt-2 text-sm">
          {selfTest.lastOkAt !== null && (
            <li>
              {t('adminWatchdog.dashboard.selfTest.lastOk', {
                time: formatDateTimeSafe(selfTest.lastOkAt),
              })}
            </li>
          )}
          {selfTest.lastFailedAt !== null && (
            <li>
              {t('adminWatchdog.dashboard.selfTest.lastFailed', {
                time: formatDateTimeSafe(selfTest.lastFailedAt),
              })}
            </li>
          )}
          <li>
            {selfTest.logToAlertSeconds === null
              ? t('adminWatchdog.dashboard.selfTest.delayUnknown')
              : t('adminWatchdog.dashboard.selfTest.delay', {
                  seconds: Math.round(selfTest.logToAlertSeconds),
                })}
          </li>
        </ul>
      </section>
    </div>
  );
}
