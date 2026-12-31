import type { ReactElement } from 'react';

import { WatchdogAddressLink } from '@/components/admin/watchdog/watchdog-address-link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  WATCHDOG_BLOCK_STATUS_LABEL_KEYS,
  WATCHDOG_ENFORCEMENT_LABEL_KEYS,
  WATCHDOG_SKIP_REASON_LABEL_KEYS,
} from '@/constants/watchdog-response.constants';
import { WatchdogBlockStatus } from '@/enums/watchdog-block-status.enum';
import { WatchdogEnforcement } from '@/enums/watchdog-enforcement.enum';
import type { WatchdogBlockRowProps } from '@/types/watchdog-response.types';
import { formatDateTimeSafe } from '@/utilities';
import { getWatchdogKindTitle } from '@/utilities/watchdog-kind-title.utility';

/** One decision about one address: what happened, why, until when, and who ended it. */
export function WatchdogBlockRow({
  block,
  onUnblock,
  disabled,
  t,
}: WatchdogBlockRowProps): ReactElement {
  const isActive = block.status === WatchdogBlockStatus.ACTIVE;
  const unblockLabel = t('adminWatchdog.response.unblock');
  return (
    <li
      className="border-border bg-card flex min-w-0 flex-col gap-2 rounded-lg border p-3 text-sm"
      data-testid="watchdog-block-row"
    >
      <div className="flex flex-wrap items-center gap-2">
        <WatchdogAddressLink address={block.address} label={block.address} />
        <Badge variant={isActive ? 'default' : 'secondary'}>
          {t(WATCHDOG_BLOCK_STATUS_LABEL_KEYS[block.status])}
        </Badge>
        {block.enforcement === null ? null : (
          <Badge
            variant={block.enforcement === WatchdogEnforcement.REFUSED ? 'destructive' : 'outline'}
          >
            {t(WATCHDOG_ENFORCEMENT_LABEL_KEYS[block.enforcement])}
          </Badge>
        )}
        {block.canUnblock ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="touch:min-h-11 ms-auto"
            onClick={() => onUnblock(block)}
            disabled={disabled}
            aria-label={`${unblockLabel}: ${block.address}`}
          >
            {unblockLabel}
          </Button>
        ) : null}
      </div>
      <p className="font-medium [overflow-wrap:anywhere]">{getWatchdogKindTitle(t, block.kind)}</p>
      <p dir="auto" className="text-muted-foreground [overflow-wrap:anywhere]">
        {block.reason}
      </p>
      {block.skipReason === null ? null : (
        <p className="font-medium">{t(WATCHDOG_SKIP_REASON_LABEL_KEYS[block.skipReason])}</p>
      )}
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-3">
        <div>
          <dt className="text-muted-foreground">{t('adminWatchdog.response.decidedAt')}</dt>
          <dd>{formatDateTimeSafe(block.createdAt)}</dd>
        </div>
        {block.expiresAt === null ? null : (
          <div>
            <dt className="text-muted-foreground">{t('adminWatchdog.response.expiresAt')}</dt>
            <dd>{formatDateTimeSafe(block.expiresAt)}</dd>
          </div>
        )}
        {block.accountsBlockedUntil === null ? null : (
          <div>
            <dt className="text-muted-foreground">{t('adminWatchdog.response.accountsUntil')}</dt>
            <dd>{formatDateTimeSafe(block.accountsBlockedUntil)}</dd>
          </div>
        )}
        {block.status === WatchdogBlockStatus.LIFTED && block.endedAt !== null ? (
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <dt className="text-muted-foreground">{t('adminWatchdog.response.unblockedBy')}</dt>
            <dd>
              {block.endedByUserId} · {formatDateTimeSafe(block.endedAt)}
            </dd>
          </div>
        ) : null}
      </dl>
    </li>
  );
}
