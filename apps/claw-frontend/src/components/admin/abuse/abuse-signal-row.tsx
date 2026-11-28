'use client';

import { Badge } from '@/components/ui/badge';
import type { AbuseSignalRowProps } from '@/types/admin-abuse.types';
import { resolveAbuseSignalLabelKey } from '@/utilities/admin-user-abuse.utility';
import { formatAdminTimestamp } from '@/utilities/admin-user-management.utility';

/**
 * One stored per-minute bucket of a signal: what it was, whether it can suspend the account or is
 * evidence only, how many there were in that window, which service raised it and when.
 */
export function AbuseSignalRow({ signal, locale, t }: AbuseSignalRowProps): React.ReactElement {
  const labelKey = resolveAbuseSignalLabelKey(signal.code);
  return (
    <li className="space-y-1 py-2" data-testid="abuse-signal">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 text-sm font-medium break-words">
          {labelKey === null ? signal.code : t(labelKey)}
        </span>
        <Badge variant={signal.counted ? 'warning' : 'info'}>
          {t(signal.counted ? 'adminAbuse.history.counted' : 'adminAbuse.history.flagOnly')}
        </Badge>
      </div>
      <p className="text-muted-foreground text-xs break-words">
        {t('adminAbuse.history.signalDetail', {
          count: signal.count,
          source: signal.source,
          date: formatAdminTimestamp(signal.bucketStart, locale),
        })}
      </p>
    </li>
  );
}
