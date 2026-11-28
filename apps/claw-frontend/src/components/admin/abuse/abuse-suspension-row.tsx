'use client';

import { Badge } from '@/components/ui/badge';
import {
  ABUSE_SUSPENSION_STATE_BADGE_VARIANTS,
  ABUSE_SUSPENSION_STATE_LABEL_KEYS,
} from '@/constants/admin-abuse-settings.constants';
import type { AbuseSuspensionRowProps } from '@/types/admin-abuse.types';
import {
  listAbuseEvidence,
  resolveAbuseSignalLabelKey,
  resolveAbuseSuspensionState,
} from '@/utilities/admin-user-abuse.utility';
import { formatAdminTimestamp } from '@/utilities/admin-user-management.utility';

/**
 * One automatic suspension: which step of the ladder, why, when it ran, who lifted it and the
 * counts it was decided on. A code this client does not know is shown as the server wrote it.
 */
export function AbuseSuspensionRow({
  suspension,
  locale,
  t,
}: AbuseSuspensionRowProps): React.ReactElement {
  const state = resolveAbuseSuspensionState(suspension);
  const reasonKey = resolveAbuseSignalLabelKey(suspension.reasonCode);
  const evidence = listAbuseEvidence(suspension.evidence).map((item) => {
    const labelKey = resolveAbuseSignalLabelKey(item.code);
    return t('adminAbuse.history.evidenceItem', {
      signal: labelKey === null ? item.code : t(labelKey),
      count: item.count,
    });
  });
  const liftedDate = formatAdminTimestamp(suspension.liftedAt, locale);

  return (
    <li className="space-y-1 py-2" data-testid={`abuse-suspension-${suspension.id}`}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="text-sm font-medium">
          {t('adminAbuse.history.step', { level: suspension.level })}
        </span>
        <Badge
          variant={ABUSE_SUSPENSION_STATE_BADGE_VARIANTS[state]}
          data-testid="abuse-suspension-state"
          data-state={state}
        >
          {t(ABUSE_SUSPENSION_STATE_LABEL_KEYS[state])}
        </Badge>
        <span className="text-muted-foreground min-w-0 text-xs break-words">
          {reasonKey === null ? suspension.reasonCode : t(reasonKey)}
        </span>
      </div>
      <p className="text-muted-foreground text-xs">
        {t('adminAbuse.history.period', {
          start: formatAdminTimestamp(suspension.startedAt, locale),
          end: formatAdminTimestamp(suspension.endsAt, locale),
        })}
      </p>
      {suspension.liftedAt === null ? null : (
        <p
          className="text-muted-foreground text-xs break-all"
          data-testid="abuse-suspension-lifted"
        >
          {suspension.liftedByUserId === null
            ? t('adminAbuse.history.liftedOn', { date: liftedDate })
            : t('adminAbuse.history.liftedOnBy', {
                date: liftedDate,
                user: suspension.liftedByUserId,
              })}
        </p>
      )}
      {evidence.length === 0 ? null : (
        <p className="text-muted-foreground text-xs">{evidence.join(' · ')}</p>
      )}
    </li>
  );
}
