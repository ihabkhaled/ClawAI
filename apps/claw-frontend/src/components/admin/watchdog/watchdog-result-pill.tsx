import type { ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import {
  WATCHDOG_RESULT_LABEL_KEYS,
  WATCHDOG_RESULT_REASON_KEYS,
  WATCHDOG_RESULT_VARIANTS,
} from '@/constants/watchdog-attack.constants';
import type { WatchdogResultPillProps } from '@/types/watchdog-attack.types';

/** Whether the attack worked, as far as the evidence shows, with the reason as its title. */
export function WatchdogResultPill({ result, t }: WatchdogResultPillProps): ReactElement {
  return (
    <Badge
      variant={WATCHDOG_RESULT_VARIANTS[result]}
      data-testid="watchdog-result-pill"
      data-result={result}
      title={t(WATCHDOG_RESULT_REASON_KEYS[result])}
    >
      {t(WATCHDOG_RESULT_LABEL_KEYS[result])}
    </Badge>
  );
}
