import type { ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import type { WatchdogActionRowProps } from '@/types/security-watchdog.types';
import { formatDateTimeSafe } from '@/utilities';
import { getWatchdogActionOutcomeBadgeVariant } from '@/utilities/watchdog-action.utility';

export function WatchdogActionRow({ action, t }: WatchdogActionRowProps): ReactElement {
  const domainLabel = t(`adminWatchdog.heartbeats.domains.${action.domain}`);
  const outcomeLabel = t(`adminWatchdog.actions.outcome.${action.outcome}`);
  return (
    <li
      data-testid="watchdog-action-row"
      className="border-border bg-card flex flex-col gap-2 rounded-lg border p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{domainLabel}</Badge>
        <span className="text-foreground text-xs font-semibold">{action.actionType}</span>
        {action.dryRun ? (
          <Badge variant="secondary" data-testid="watchdog-action-dry-run">
            {t('adminWatchdog.actions.dryRun')}
          </Badge>
        ) : null}
        <Badge variant={getWatchdogActionOutcomeBadgeVariant(action.outcome)}>{outcomeLabel}</Badge>
        <span className="text-muted-foreground ms-auto text-xs">
          {formatDateTimeSafe(action.createdAt)}
        </span>
      </div>
      <p dir="auto" className="text-muted-foreground text-sm">
        {action.description}
      </p>
    </li>
  );
}
