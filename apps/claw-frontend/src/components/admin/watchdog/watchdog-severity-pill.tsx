import type { ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { WatchdogSeverityPillProps } from '@/types/watchdog-explorer.types';
import { getWatchdogSeverityPill } from '@/utilities/watchdog-severity-class.utility';

export function WatchdogSeverityPill({ severity, t }: WatchdogSeverityPillProps): ReactElement {
  const pill = getWatchdogSeverityPill(severity);
  const text = pill.labelKey === null ? (severity ?? '—') : t(pill.labelKey);
  return (
    <Badge
      variant={pill.variant}
      className={cn(pill.className)}
      data-testid="watchdog-severity-pill"
    >
      {text}
    </Badge>
  );
}
