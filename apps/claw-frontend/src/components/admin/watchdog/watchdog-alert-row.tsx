import type { ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { WatchdogAlertRowProps } from '@/types/security-watchdog.types';
import { formatDateTimeSafe, formatTimeAgo } from '@/utilities';
import { getWatchdogSeverityBadgeVariant } from '@/utilities/watchdog-severity.utility';

export function WatchdogAlertRow({
  alert,
  onAcknowledge,
  isAcknowledging,
  disabled,
  t,
}: WatchdogAlertRowProps): ReactElement {
  const severityLabel = t(`adminWatchdog.alerts.severity.${alert.severity}`);
  const domainLabel = t(`adminWatchdog.heartbeats.domains.${alert.domain}`);
  const occurrenceCount = alert.occurrenceCount ?? 1;
  const lastSeenAt = alert.lastSeenAt ?? alert.createdAt;
  let statusLabel: string | null = null;
  if (alert.status === 'stored') {
    statusLabel = t('adminWatchdog.alerts.status.stored');
  } else if (alert.status === 'email-failed') {
    statusLabel = t('adminWatchdog.alerts.status.emailFailed');
  }
  const ackLabel = t('adminWatchdog.alerts.acknowledge');
  return (
    <li
      data-testid="watchdog-alert-row"
      className="border-border bg-card flex flex-col gap-2 rounded-lg border p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{domainLabel}</Badge>
        <Badge variant={getWatchdogSeverityBadgeVariant(alert.severity)}>{severityLabel}</Badge>
        {statusLabel === null ? null : (
          <Badge
            variant={alert.status === 'email-failed' ? 'destructive' : 'secondary'}
            data-testid="watchdog-alert-status"
          >
            {statusLabel}
          </Badge>
        )}
        <span className="text-muted-foreground ms-auto text-xs">
          {formatDateTimeSafe(alert.createdAt)}
        </span>
      </div>
      <p dir="auto" className="text-foreground text-sm">
        {alert.explanation}
      </p>
      {occurrenceCount > 1 ? (
        <p className="text-muted-foreground text-xs" data-testid="watchdog-alert-occurrence">
          {t('adminWatchdog.alerts.occurrence', {
            count: occurrenceCount,
            time: formatTimeAgo(lastSeenAt),
          })}
        </p>
      ) : null}
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => onAcknowledge(alert.id)}
          disabled={disabled || isAcknowledging}
          isLoading={isAcknowledging}
          aria-label={`${ackLabel}: ${alert.explanation}`}
        >
          {isAcknowledging ? t('adminWatchdog.alerts.acknowledging') : ackLabel}
        </Button>
      </div>
    </li>
  );
}
