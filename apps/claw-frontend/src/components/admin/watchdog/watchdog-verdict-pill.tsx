import type { ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import type { WatchdogVerdictPillProps } from '@/types/watchdog-explorer.types';
import { getWatchdogVerdictPill } from '@/utilities/watchdog-verdict.utility';

export function WatchdogVerdictPill({ verdict, t }: WatchdogVerdictPillProps): ReactElement {
  if (verdict === null || verdict === undefined || verdict === '') {
    return <span className="text-muted-foreground">—</span>;
  }
  const pill = getWatchdogVerdictPill(verdict);
  return (
    <Badge variant={pill.variant} data-testid="watchdog-verdict-pill">
      {pill.labelKey === null ? verdict : t(pill.labelKey)}
    </Badge>
  );
}
