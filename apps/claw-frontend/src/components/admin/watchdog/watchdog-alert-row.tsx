import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ReactElement } from 'react';

import { WatchdogAlertDetail } from '@/components/admin/watchdog/watchdog-alert-detail';
import { WatchdogCampaignSummary } from '@/components/admin/watchdog/watchdog-campaign-summary';
import { WatchdogOutcomePill } from '@/components/admin/watchdog/watchdog-outcome-pill';
import { WatchdogOwnWorkBadge } from '@/components/admin/watchdog/watchdog-own-work-badge';
import { WatchdogVerdictPill } from '@/components/admin/watchdog/watchdog-verdict-pill';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import type { WatchdogAlertRowProps } from '@/types/security-watchdog.types';
import { formatDateTimeSafe } from '@/utilities';
import { withWatchdogProbeFamily } from '@/utilities/watchdog-campaign.utility';
import { getWatchdogSeverityBadgeVariant } from '@/utilities/watchdog-severity.utility';

export function WatchdogAlertRow({
  alert,
  onAcknowledge,
  isAcknowledging,
  disabled,
  t,
  isExpanded = false,
  onToggle,
  detail,
  selection,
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
  const isAcknowledged = Boolean(alert.acknowledgedAt);
  const panelId = `watchdog-alert-detail-${alert.id}`;
  const Chevron = isExpanded ? ChevronDown : ChevronRight;
  return (
    <li
      data-testid="watchdog-alert-row"
      className="border-border bg-card flex flex-col gap-2 rounded-lg border p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        {selection === undefined || isAcknowledged ? null : (
          <Checkbox
            checked={selection.isSelected}
            onCheckedChange={() => selection.onToggle(alert.id)}
            disabled={disabled}
            aria-label={t('adminWatchdog.triage.bulk.selectOne', { alert: alert.explanation })}
          />
        )}
        {alert.domain ? <Badge variant="outline">{domainLabel}</Badge> : null}
        <Badge variant={getWatchdogSeverityBadgeVariant(alert.severity)}>{severityLabel}</Badge>
        {alert.verdict ? <WatchdogVerdictPill verdict={alert.verdict} t={t} /> : null}
        <WatchdogOutcomePill outcome={alert.outcome} kind={alert.kind} t={t} />
        <WatchdogOwnWorkBadge actor={alert.ownWorkActor} t={t} />
        {isAcknowledged ? (
          <Badge variant="secondary">{t('adminWatchdog.pages.alerts.acknowledgedLabel')}</Badge>
        ) : null}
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
      <WatchdogCampaignSummary
        alert={withWatchdogProbeFamily(alert, isExpanded ? detail?.data?.alert : undefined)}
        t={t}
      />
      {occurrenceCount > 1 ? (
        <p className="text-muted-foreground text-xs" data-testid="watchdog-alert-occurrence">
          {t('adminWatchdog.alerts.occurrence', {
            count: occurrenceCount,
            // A date, not "5 minutes ago": that helper writes English in every language.
            time: formatDateTimeSafe(lastSeenAt),
          })}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {isAcknowledged ? null : (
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
        )}
        {onToggle === undefined ? null : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onToggle(alert.id)}
            aria-expanded={isExpanded}
            aria-controls={isExpanded ? panelId : undefined}
            className="touch:min-h-11 gap-1"
          >
            <Chevron className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
            {t(
              isExpanded
                ? 'adminWatchdog.pages.alerts.hideDetails'
                : 'adminWatchdog.pages.alerts.showDetails',
            )}
          </Button>
        )}
      </div>
      {isExpanded ? <WatchdogAlertDetail alert={alert} id={panelId} detail={detail} t={t} /> : null}
    </li>
  );
}
