import type { ReactElement } from 'react';

import { WatchdogGlossaryLink } from '@/components/admin/watchdog/watchdog-glossary-link';
import { Badge } from '@/components/ui/badge';
import type { WatchdogOutcomePillProps } from '@/types/watchdog-attack.types';
import { getWatchdogOutcomePill } from '@/utilities/watchdog-attack-outcome.utility';

/** What the server answered, in words, linking to the glossary. Nothing when it was never recorded. */
export function WatchdogOutcomePill({
  outcome,
  t,
  withHelp = true,
}: WatchdogOutcomePillProps): ReactElement | null {
  if (outcome === null || outcome === undefined || outcome === '') {
    return null;
  }
  const pill = getWatchdogOutcomePill(outcome);
  const label = pill.labelKey === null ? outcome : t(pill.labelKey);
  const badge = (
    <Badge variant={pill.variant} data-testid="watchdog-outcome-pill" data-outcome={outcome}>
      {label}
    </Badge>
  );
  return withHelp ? (
    <WatchdogGlossaryLink label={label} t={t}>
      {badge}
    </WatchdogGlossaryLink>
  ) : (
    badge
  );
}
