import type { ReactElement } from 'react';

import { UserPresenceDot } from '@/components/admin/user-presence-dot';
import { PresenceState } from '@/enums/presence-state.enum';
import type { UserClientPresenceListProps } from '@/types/client-surface.types';
import {
  formatAdminTimestamp,
  resolvePresenceState,
} from '@/utilities/admin-user-management.utility';
import { clientSurfaceLabel } from '@/utilities/client-surface.utility';

/** Every app one account has used: online now, or when it was last seen. */
export function UserClientPresenceList({
  presence,
  locale,
  t,
}: UserClientPresenceListProps): ReactElement {
  if (presence.length === 0) {
    return <p className="text-muted-foreground text-sm">{t('clientSurface.detailAppsNone')}</p>;
  }
  return (
    <ul className="space-y-1">
      {presence.map((entry) => {
        const state = resolvePresenceState(entry.lastSeenAt);
        return (
          <li
            key={entry.client}
            className="flex flex-wrap items-center gap-2 text-sm font-medium"
            data-testid={`client-presence-${entry.client}`}
          >
            <UserPresenceDot state={state} t={t} />
            <span>{clientSurfaceLabel(entry.client, t)}</span>
            <span className="text-muted-foreground text-xs font-normal">
              {state === PresenceState.ONLINE
                ? t('clientSurface.detailAppOnline')
                : t('clientSurface.detailAppLastSeen', {
                    date: formatAdminTimestamp(entry.lastSeenAt, locale),
                  })}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
