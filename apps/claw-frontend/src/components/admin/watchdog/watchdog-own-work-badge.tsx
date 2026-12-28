import type { ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import type { WatchdogOwnWorkBadgeProps } from '@/types/security-watchdog.types';

export function WatchdogOwnWorkBadge({ actor, t }: WatchdogOwnWorkBadgeProps): ReactElement | null {
  return actor ? (
    <Badge variant="secondary" className="self-start" data-testid="watchdog-own-work">
      {t('adminWatchdog.pages.alerts.ownWork', { actor })}
    </Badge>
  ) : null;
}
