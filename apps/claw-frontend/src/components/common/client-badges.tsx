import type { ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import type { ClientBadgesProps } from '@/types/client-surface.types';
import { clientSurfaceLabel, formatClientNames } from '@/utilities/client-surface.utility';

/** The apps a user is online on right now, as small badges. Nothing when none. */
export function ClientBadges({ clients, t }: ClientBadgesProps): ReactElement | null {
  if (clients === undefined || clients.length === 0) {
    return null;
  }
  const label = t('clientSurface.onlineOn', { apps: formatClientNames(clients, t) });
  return (
    <span className="flex flex-wrap gap-1" aria-label={label} title={label} role="group">
      {clients.map((client) => (
        <Badge key={client} variant="secondary" className="text-xs font-normal whitespace-nowrap">
          {clientSurfaceLabel(client, t)}
        </Badge>
      ))}
    </span>
  );
}
