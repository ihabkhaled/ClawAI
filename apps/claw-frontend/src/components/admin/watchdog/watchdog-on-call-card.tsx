import type { ReactElement } from 'react';

import { WatchdogOutcomePill } from '@/components/admin/watchdog/watchdog-outcome-pill';
import { WatchdogSeverityPill } from '@/components/admin/watchdog/watchdog-severity-pill';
import { Button } from '@/components/ui/button';
import type { WatchdogOnCallCardProps } from '@/types/watchdog-operations.types';
import { formatDateTimeSafe } from '@/utilities';
import { getWatchdogKindTitle } from '@/utilities/watchdog-kind-title.utility';

/** One alert with its single action. Its text can come from an attacker: plain text only. */
export function WatchdogOnCallCard({
  alert,
  isAcknowledging,
  onAcknowledge,
  t,
}: WatchdogOnCallCardProps): ReactElement {
  return (
    <li
      data-testid="watchdog-on-call-card"
      className="border-border bg-card flex min-w-0 flex-col gap-2 rounded-lg border p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <WatchdogSeverityPill severity={alert.severity} t={t} />
        <WatchdogOutcomePill outcome={alert.outcome} kind={alert.kind} t={t} />
        <span className="text-muted-foreground text-xs">
          {formatDateTimeSafe(alert.lastSeenAt ?? alert.createdAt)}
        </span>
      </div>
      <p className="text-base font-semibold break-words">{getWatchdogKindTitle(t, alert.kind)}</p>
      <p dir="auto" className="text-sm break-words">
        {alert.explanation}
      </p>
      <Button
        type="button"
        className="min-h-11 w-full sm:w-auto sm:self-start"
        disabled={isAcknowledging}
        onClick={() => onAcknowledge(alert.id)}
      >
        {isAcknowledging
          ? t('adminWatchdog.alerts.acknowledging')
          : t('adminWatchdog.alerts.acknowledge')}
      </Button>
    </li>
  );
}
