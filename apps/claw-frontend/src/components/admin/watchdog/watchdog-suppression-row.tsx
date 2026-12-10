import type { ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { WATCHDOG_SUPPRESSION_STATUS_LABEL_KEYS } from '@/constants/watchdog-triage.constants';
import { WatchdogSuppressionStatus } from '@/enums/watchdog-suppression-status.enum';
import type { WatchdogSuppressionRowProps } from '@/types/watchdog-triage.types';
import { formatDateTimeSafe } from '@/utilities';
import { getWatchdogKindTitle } from '@/utilities/watchdog-kind-title.utility';
import { getWatchdogSuppressionStatus } from '@/utilities/watchdog-triage.utility';

/** One rule: what it covers, why, who made it, until when and how often it matched. */
export function WatchdogSuppressionRow({
  rule,
  onRevoke,
  disabled,
  t,
}: WatchdogSuppressionRowProps): ReactElement {
  const status = getWatchdogSuppressionStatus(rule);
  const isActive = status === WatchdogSuppressionStatus.ACTIVE;
  const revokeLabel = t('adminWatchdog.triage.suppressions.revoke');
  return (
    <li
      className="border-border bg-card flex min-w-0 flex-col gap-2 rounded-lg border p-3 text-sm"
      data-testid="watchdog-suppression-row"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span dir="ltr" className="font-medium [overflow-wrap:anywhere]">
          {getWatchdogKindTitle(t, rule.kind)}
        </span>
        <Badge variant={isActive ? 'default' : 'secondary'}>
          {t(WATCHDOG_SUPPRESSION_STATUS_LABEL_KEYS[status])}
        </Badge>
        {isActive ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="touch:min-h-11 ms-auto"
            onClick={() => onRevoke(rule)}
            disabled={disabled}
            aria-label={`${revokeLabel}: ${getWatchdogKindTitle(t, rule.kind)}`}
          >
            {revokeLabel}
          </Button>
        ) : null}
      </div>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <dt className="text-muted-foreground">{t('adminWatchdog.triage.suppressions.source')}</dt>
          <dd>{rule.source ?? t('adminWatchdog.triage.suppressions.anySource')}</dd>
        </div>
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <dt className="text-muted-foreground">
            {t('adminWatchdog.triage.suppressions.pathPrefix')}
          </dt>
          <dd>{rule.pathPrefix ?? t('adminWatchdog.triage.suppressions.anyPath')}</dd>
        </div>
        <div className="min-w-0 [overflow-wrap:anywhere] sm:col-span-2">
          <dt className="text-muted-foreground">{t('adminWatchdog.triage.suppressions.reason')}</dt>
          <dd dir="auto">{rule.reason}</dd>
        </div>
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <dt className="text-muted-foreground">{t('adminWatchdog.triage.suppressions.author')}</dt>
          <dd>{rule.authorId}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            {t('adminWatchdog.triage.suppressions.expires')}
          </dt>
          <dd>{formatDateTimeSafe(rule.expiresAt)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('adminWatchdog.triage.suppressions.hits')}</dt>
          <dd>{rule.hits}</dd>
        </div>
      </dl>
    </li>
  );
}
